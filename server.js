#!/usr/bin/env node

'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT) || 8080;
const SITE_DIR = path.join(__dirname, 'site');
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png'
};

const server = http.createServer((request, response) => {
  const pathname = new URL(request.url, `http://${request.headers.host}`).pathname;
  const relative = pathname === '/' ? 'index.html' : pathname.slice(1);
  const filename = path.resolve(SITE_DIR, relative);

  if (!filename.startsWith(`${SITE_DIR}${path.sep}`)) {
    response.writeHead(403).end('Forbidden');
    return;
  }

  fs.readFile(filename, (error, data) => {
    if (error) {
      response.writeHead(404).end('Not found');
      return;
    }
    response.writeHead(200, {
      'Content-Type': MIME_TYPES[path.extname(filename)] || 'application/octet-stream'
    });
    response.end(data);
  });
});

const sockets = new WebSocketServer({ server, path: '/ws' });

sockets.on('connection', (socket) => {
  const state = { matrix: null, cancelled: false };
  sendStatus(socket);

  socket.on('message', (buffer) => {
    const message = buffer.toString();

    if (message.includes('<TspStatusRequest>')) {
      sendStatus(socket);
      return;
    }

    if (message.includes('<TspCreate>')) {
      try {
        state.cancelled = false;
        state.matrix = createMatrix(message);
        socket.send(`<TspAccepted><TspMatrix>${serializeMatrix(state.matrix)}</TspMatrix></TspAccepted>`);
      } catch (error) {
        socket.send(`<TspError><TspMessage>${escapeXml(error.message)}</TspMessage></TspError>`);
      }
      return;
    }

    if (message.includes('<TspStart>')) {
      if (!state.matrix) {
        socket.send('<TspError><TspMessage>Prepare a matrix first.</TspMessage></TspError>');
        return;
      }
      runJob(socket, state);
      return;
    }

    if (message.includes('<TspCancel>')) {
      state.cancelled = true;
      socket.send('<TspCancelled></TspCancelled>');
    }
  });
});

server.listen(PORT, () => {
  console.log(`Route Lab is running at http://localhost:${PORT}`);
});

function sendStatus(socket) {
  socket.send('<TspStatus><TspOnline>1</TspOnline><TspBusy>0</TspBusy><TspQueue>0</TspQueue><TspQueueMax>1</TspQueueMax></TspStatus>');
}

function createMatrix(message) {
  const count = readInteger(message, 'TspCities', 3, 15);
  const maximum = readInteger(message, 'TspMaximum', 1, 255);
  const mode = readTag(message, 'TspMode');

  if (mode === 'manual') {
    const matrix = readTag(message, 'TspMatrix').split(';').map((row) => row.split(',').map(Number));
    validateMatrix(matrix, count, maximum);
    return matrix;
  }

  return Array.from({ length: count }, (_, row) =>
    Array.from({ length: count }, (_, column) => row === column ? 0 : 1 + Math.floor(Math.random() * maximum))
  );
}

function runJob(socket, state) {
  const startedAt = Date.now();
  const matrix = state.matrix;
  state.cancelled = false;
  socket.send(`<TspStarted><TspMatrix>${serializeMatrix(matrix)}</TspMatrix><TspElapsed>0</TspElapsed></TspStarted>`);

  setTimeout(() => {
    if (state.cancelled || socket.readyState !== socket.OPEN) return;
    const result = heldKarp(matrix);
    const elapsed = Date.now() - startedAt;
    const disk = result.states * 16;
    socket.send(`<TspComplete><TspCost>${result.cost}</TspCost><TspRoute>${result.route.map((city) => city + 1).join(',')}</TspRoute><TspElapsed>${elapsed}</TspElapsed><TspCalculations>${result.transitions}</TspCalculations><TspDisk>${disk}</TspDisk></TspComplete>`);
  }, 30);
}

function heldKarp(matrix) {
  const count = matrix.length;
  const subsetCount = 1 << (count - 1);
  const costs = Array.from({ length: subsetCount }, () => new Float64Array(count).fill(Infinity));
  const parents = Array.from({ length: subsetCount }, () => new Int16Array(count).fill(-1));
  let transitions = 0;
  let states = 0;

  for (let city = 1; city < count; city += 1) {
    const mask = 1 << (city - 1);
    costs[mask][city] = matrix[0][city];
    states += 1;
  }

  for (let mask = 1; mask < subsetCount; mask += 1) {
    for (let city = 1; city < count; city += 1) {
      const bit = 1 << (city - 1);
      if (!(mask & bit)) continue;
      const previousMask = mask ^ bit;
      if (!previousMask) continue;

      for (let previous = 1; previous < count; previous += 1) {
        if (!(previousMask & (1 << (previous - 1)))) continue;
        transitions += 1;
        const candidate = costs[previousMask][previous] + matrix[previous][city];
        if (candidate < costs[mask][city]) {
          costs[mask][city] = candidate;
          parents[mask][city] = previous;
        }
      }
      if (Number.isFinite(costs[mask][city])) states += 1;
    }
  }

  const fullMask = subsetCount - 1;
  let bestCost = Infinity;
  let lastCity = -1;
  for (let city = 1; city < count; city += 1) {
    const candidate = costs[fullMask][city] + matrix[city][0];
    transitions += 1;
    if (candidate < bestCost) {
      bestCost = candidate;
      lastCity = city;
    }
  }

  const reversed = [];
  let mask = fullMask;
  while (lastCity > 0) {
    reversed.push(lastCity);
    const previous = parents[mask][lastCity];
    mask ^= 1 << (lastCity - 1);
    lastCity = previous;
  }

  return { cost: bestCost, route: [0, ...reversed.reverse(), 0], transitions, states };
}

function readTag(xml, name) {
  const match = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  if (!match) throw new Error(`Missing ${name}.`);
  return match[1];
}

function readInteger(xml, name, minimum, maximum) {
  const value = Number(readTag(xml, name));
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${name} must be an integer from ${minimum} through ${maximum}.`);
  }
  return value;
}

function validateMatrix(matrix, count, maximum) {
  if (matrix.length !== count || matrix.some((row) => row.length !== count)) throw new Error('The matrix must be square.');
  matrix.forEach((row, rowIndex) => row.forEach((value, columnIndex) => {
    if (!Number.isInteger(value) || value < 0 || value > maximum) throw new Error('Matrix values are out of range.');
    if (rowIndex === columnIndex && value !== 0) throw new Error('Diagonal values must be zero.');
  }));
}

function serializeMatrix(matrix) {
  return matrix.map((row) => row.join(',')).join(';');
}

function escapeXml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}
