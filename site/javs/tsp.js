(function () {
  'use strict';

  const MIN_CITIES = 3;
  const MAX_CITIES = 15;
  const MAX_EDGE_COST = 255;
  const SOCKET_URL = `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws`;

  const elements = {
    workerDot: document.getElementById('workerDot'),
    workerStatus: document.getElementById('workerStatus'),
    queueStatus: document.getElementById('queueStatus'),
    cityCount: document.getElementById('cityCount'),
    maxEdgeValue: document.getElementById('maxEdgeValue'),
    prepareMatrix: document.getElementById('prepareMatrix'),
    start: document.getElementById('startTsp'),
    cancel: document.getElementById('cancelTsp'),
    message: document.getElementById('tspMessage'),
    matrixTitle: document.getElementById('matrixTitle'),
    matrixEmpty: document.getElementById('matrixEmpty'),
    matrixWrap: document.getElementById('matrixWrap'),
    resultState: document.getElementById('resultState'),
    elapsed: document.getElementById('elapsedValue'),
    bestCost: document.getElementById('bestCost'),
    calculations: document.getElementById('calculationCount'),
    diskSize: document.getElementById('diskSize'),
    bestRoute: document.getElementById('bestRoute'),
    progressLog: document.getElementById('progressLog')
  };

  let socket = null;
  let reconnectTimer = null;
  let workerOnline = false;
  let jobPending = false;
  let matrixReady = false;

  function connect() {
    clearTimeout(reconnectTimer);
    setConnectionState('connecting');
    socket = new WebSocket(SOCKET_URL);

    socket.addEventListener('open', function () {
      setConnectionState('connected');
      sendXml('<Ply>2</Ply>');
      sendXml('<TspStatusRequest>1</TspStatusRequest>');
    });

    socket.addEventListener('message', function (event) {
      if (event.data === 'pong') return;

      parseTspMessages(String(event.data)).forEach(handleTspMessage);
    });

    socket.addEventListener('close', function () {
      workerOnline = false;
      setConnectionState('offline');
      reconnectTimer = setTimeout(connect, 3000);
    });

    socket.addEventListener('error', function () {
      elements.message.textContent = 'The live service connection failed. Reconnecting…';
    });
  }

  function setConnectionState(state) {
    elements.workerDot.className = `tsp-status-dot ${state}`;

    if (state === 'connecting') {
      elements.workerStatus.textContent = 'Connecting…';
    } else if (state === 'connected') {
      elements.workerStatus.textContent = 'Server connected';
    } else {
      elements.workerStatus.textContent = 'Server offline';
      elements.queueStatus.textContent = 'Queue status unavailable';
    }

    updateStartButton();
  }

  function handleTspMessage(data) {
    switch (data.type) {
      case 'tsp.status':
        workerOnline = data.workerOnline === true || data.online === true;
        elements.workerDot.className = `tsp-status-dot ${workerOnline ? 'online' : 'offline'}`;
        elements.workerStatus.textContent = workerOnline ? (data.busy ? 'Worker busy' : 'Worker ready') : 'Worker offline';
        elements.queueStatus.textContent = formatQueueStatus(data);
        if (!jobPending) {
          elements.message.textContent = workerOnline
            ? 'Choose a matrix source and start a calculation.'
            : 'The calculation computer is temporarily unavailable.';
        }
        updateStartButton();
        break;

      case 'tsp.job.accepted':
      case 'tsp.job.queued':
        jobPending = false;
        matrixReady = true;
        elements.resultState.textContent = 'Matrix ready';
        elements.message.textContent = 'The matrix is ready. Start the calculation when you are ready.';
        elements.cancel.hidden = true;
        showReturnedMatrix(data.matrix);
        updateStartButton();
        break;

      case 'tsp.job.started':
        jobPending = true;
        matrixReady = false;
        elements.cancel.disabled = false;
        elements.resultState.textContent = 'Calculating';
        elements.message.textContent = 'Exact route calculation is running on the remote worker.';
        showReturnedMatrix(data.matrix);
        updateResult(data, false);
        updateStartButton();
        break;

      case 'tsp.job.progress':
        elements.resultState.textContent = 'Calculating';
        updateResult(data, true);
        break;

      case 'tsp.job.complete':
        elements.resultState.textContent = 'Optimal route found';
        elements.message.textContent = 'Calculation complete. The displayed route is proven optimal.';
        updateResult(data, true);
        finishJob();
        break;

      case 'tsp.job.cancelled':
        elements.resultState.textContent = 'Cancelled';
        elements.message.textContent = 'The queued job was cancelled.';
        finishJob();
        break;

      case 'tsp.cancel.forwarded':
        elements.message.textContent = 'Cancellation request forwarded to the calculation worker.';
        break;

      case 'tsp.job.error':
      case 'tsp.error':
        elements.resultState.textContent = 'Could not calculate';
        elements.message.textContent = data.message || 'The calculation worker reported an error.';
        finishJob();
        break;
    }
  }

  function formatQueueStatus(data) {
    const count = Number.isInteger(data.queueLength) ? data.queueLength : 0;
    if (!workerOnline) return 'No calculations available';
    if (data.busy) return `${count} waiting in queue`;
    return count ? `${count} waiting in queue` : 'Queue is empty';
  }

  function finishJob() {
    jobPending = false;
    matrixReady = false;
    elements.cancel.hidden = true;
    updateStartButton();
    sendXml('<TspStatusRequest>1</TspStatusRequest>');
  }

  function updateResult(data, addLog) {
    if (Number.isFinite(data.minCost)) elements.bestCost.textContent = String(data.minCost);
    if (Array.isArray(data.route)) elements.bestRoute.textContent = data.route.join(' → ');
    if (Number.isFinite(data.elapsedMs)) elements.elapsed.textContent = formatDuration(data.elapsedMs);
    if (Number.isFinite(data.calculations)) elements.calculations.textContent = Number(data.calculations).toLocaleString();
    if (Number.isFinite(data.diskSize)) elements.diskSize.textContent = formatBytes(data.diskSize);

    if (addLog && Number.isFinite(data.minCost)) {
      const empty = elements.progressLog.querySelector('.tsp-log-empty');
      if (empty) empty.remove();

      const item = document.createElement('li');
      const cost = document.createElement('strong');
      const detail = document.createElement('span');
      cost.textContent = `Cost ${data.minCost}`;
      detail.textContent = `${formatDuration(data.elapsedMs || 0)}${Array.isArray(data.route) ? ` · ${data.route.join('–')}` : ''}`;
      item.append(cost, detail);
      elements.progressLog.appendChild(item);
      elements.progressLog.scrollTop = elements.progressLog.scrollHeight;
    }
  }

  function showReturnedMatrix(matrix) {
    if (!Array.isArray(matrix) || matrix.length < MIN_CITIES) return;
    elements.cityCount.value = matrix.length;
    renderMatrix(matrix, false);
  }

  function getMode() {
    return document.querySelector('input[name="matrixMode"]:checked').value;
  }

  function prepareMatrix() {
    const count = readInteger(elements.cityCount, MIN_CITIES, MAX_CITIES, 'City count');
    if (count === null) return;

    if (getMode() === 'manual') {
      matrixReady = false;
      elements.matrixTitle.textContent = 'Enter cost matrix';
      renderMatrix(createBlankMatrix(count), true);
      elements.message.textContent = 'Fill every off-diagonal cost, then start the calculation.';
    } else {
      matrixReady = false;
      elements.matrixTitle.textContent = 'Cost matrix';
      elements.matrixWrap.hidden = true;
      elements.matrixEmpty.hidden = false;
      elements.matrixEmpty.textContent = 'A random matrix will be generated by the calculation worker.';
      elements.message.textContent = 'The worker will generate a directed random cost matrix.';
    }

    updateStartButton();
  }

  function handlePrepareMatrix() {
    if (getMode() === 'random') {
      startCalculation();
      return;
    }

    prepareMatrix();
  }

  function handleMatrixModeChange() {
    prepareMatrix();
  }

  function renderMatrix(matrix, editable) {
    const table = document.createElement('table');
    table.className = 'tsp-matrix';
    const head = document.createElement('thead');
    const headRow = document.createElement('tr');
    headRow.appendChild(document.createElement('th'));

    for (let column = 0; column < matrix.length; column += 1) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = String(column + 1);
      headRow.appendChild(th);
    }
    head.appendChild(headRow);
    table.appendChild(head);

    const body = document.createElement('tbody');
    matrix.forEach(function (row, rowIndex) {
      const tr = document.createElement('tr');
      const label = document.createElement('th');
      label.scope = 'row';
      label.textContent = String(rowIndex + 1);
      tr.appendChild(label);

      row.forEach(function (value, columnIndex) {
        const td = document.createElement('td');
        if (editable) {
          const input = document.createElement('input');
          input.type = 'number';
          input.min = '0';
          input.max = String(MAX_EDGE_COST);
          input.step = '1';
          input.inputMode = 'numeric';
          input.value = String(value);
          input.dataset.row = String(rowIndex);
          input.dataset.column = String(columnIndex);
          input.setAttribute('aria-label', `Cost from city ${rowIndex + 1} to city ${columnIndex + 1}`);
          if (rowIndex === columnIndex) {
            input.value = '0';
            input.readOnly = true;
            input.className = 'diagonal';
          }
          td.appendChild(input);
        } else {
          td.textContent = String(value);
          if (rowIndex === columnIndex) td.className = 'diagonal';
        }
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });
    table.appendChild(body);

    elements.matrixWrap.replaceChildren(table);
    elements.matrixWrap.hidden = false;
    elements.matrixEmpty.hidden = true;
  }

  function createBlankMatrix(count) {
    return Array.from({ length: count }, function (_, row) {
      return Array.from({ length: count }, function (_, column) {
        return row === column ? 0 : 1;
      });
    });
  }

  function readManualMatrix() {
    const count = readInteger(elements.cityCount, MIN_CITIES, MAX_CITIES, 'City count');
    if (count === null) return null;

    const inputs = elements.matrixWrap.querySelectorAll('input[data-row]');
    if (inputs.length !== count * count) {
      setError('Prepare the manual matrix after changing the city count.');
      return null;
    }

    const matrix = Array.from({ length: count }, function () { return Array(count).fill(0); });
    for (const input of inputs) {
      const value = Number(input.value);
      const row = Number(input.dataset.row);
      const column = Number(input.dataset.column);
      if (!Number.isInteger(value) || value < 0 || value > MAX_EDGE_COST) {
        input.focus();
        setError(`Every matrix value must be an integer from 0 to ${MAX_EDGE_COST}.`);
        return null;
      }
      if (row === column && value !== 0) {
        input.focus();
        setError('Every diagonal value must be zero.');
        return null;
      }
      matrix[row][column] = value;
    }
    return matrix;
  }

  function startCalculation() {
    if (jobPending) return;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      setError('The site is not connected to the server.');
      return;
    }
    if (!workerOnline) {
      setError('The calculation worker is currently offline.');
      return;
    }

    if (matrixReady) {
      jobPending = true;
      elements.cancel.disabled = false;
      elements.resultState.textContent = 'Starting';
      elements.message.textContent = 'Starting the calculation…';
      sendXml('<TspStart>1</TspStart>');
      updateStartButton();
      return;
    }

    const cityCount = readInteger(elements.cityCount, MIN_CITIES, MAX_CITIES, 'City count');
    const maxValue = readInteger(elements.maxEdgeValue, 1, MAX_EDGE_COST, 'Maximum edge cost');
    if (cityCount === null || maxValue === null) return;

    const mode = getMode();
    const request = { mode: mode, cityCount: cityCount, maxValue: maxValue };

    if (mode === 'manual') {
      request.matrix = readManualMatrix();
      if (!request.matrix) return;
    }

    resetResult();
    jobPending = true;
    elements.resultState.textContent = 'Submitting';
    elements.message.textContent = 'Sending the job to the calculation worker…';
    sendXml(buildCreateMessage(request));
    updateStartButton();
  }

  function cancelJob() {
    if (sendXml('<TspCancel>1</TspCancel>')) {
      elements.message.textContent = 'Cancellation requested…';
      elements.cancel.disabled = true;
    } else {
      setError('Could not send the cancellation request because the server connection is closed.');
    }
  }

  function resetResult() {
    matrixReady = false;
    elements.elapsed.textContent = '0 ms';
    elements.bestCost.textContent = '—';
    elements.calculations.textContent = '—';
    elements.diskSize.textContent = '—';
    elements.bestRoute.textContent = '—';
    elements.cancel.disabled = false;
    elements.progressLog.replaceChildren();
    const empty = document.createElement('li');
    empty.className = 'tsp-log-empty';
    empty.textContent = 'Waiting for the first improved route.';
    elements.progressLog.appendChild(empty);
  }

  function readInteger(input, minimum, maximum, label) {
    const value = Number(input.value);
    if (!Number.isInteger(value) || value < minimum || value > maximum) {
      setError(`${label} must be an integer from ${minimum} to ${maximum}.`);
      input.focus();
      return null;
    }
    return value;
  }

  function setError(text) {
    elements.message.textContent = text;
    elements.message.classList.add('error');
    setTimeout(function () { elements.message.classList.remove('error'); }, 2000);
  }

  function updateStartButton() {
    const manualMatrixPrepared = getMode() === 'manual'
      && !elements.matrixWrap.hidden
      && elements.matrixWrap.querySelectorAll('input[data-row]').length > 0;
    const canStart = matrixReady || manualMatrixPrepared;

    elements.start.disabled = jobPending || !canStart || !workerOnline || !socket || socket.readyState !== WebSocket.OPEN;
    elements.cancel.hidden = !jobPending;
    elements.prepareMatrix.disabled = jobPending;
    elements.cityCount.disabled = jobPending;
    elements.maxEdgeValue.disabled = jobPending;
    document.querySelectorAll('input[name="matrixMode"]').forEach(function (input) {
      input.disabled = jobPending;
    });
  }

  function sendXml(message) {
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;

    try {
      socket.send(message.replace(/[\r\n]+/g, ''));
      return true;
    } catch (error) {
      return false;
    }
  }

  function buildCreateMessage(request) {
    const matrix = request.matrix
      ? `<TspMatrix>${request.matrix.map(function (row) { return row.join(','); }).join(';')}</TspMatrix>`
      : '';
    return `<TspCreate><TspMode>${request.mode}</TspMode><TspCities>${request.cityCount}</TspCities><TspMaximum>${request.maxValue}</TspMaximum>${matrix}</TspCreate>`;
  }

  function parseTspMessages(payload) {
    const documentXml = new DOMParser().parseFromString(`<TspEnvelope>${payload}</TspEnvelope>`, 'application/xml');
    if (documentXml.querySelector('parsererror')) return [];

    return Array.from(documentXml.documentElement.children).map(function (node) {
      const typeByTag = {
        TspStatus: 'tsp.status',
        TspAccepted: 'tsp.job.accepted',
        TspQueued: 'tsp.job.queued',
        TspStarted: 'tsp.job.started',
        TspProgress: 'tsp.job.progress',
        TspComplete: 'tsp.job.complete',
        TspCancelled: 'tsp.job.cancelled',
        TspCancelForwarded: 'tsp.cancel.forwarded',
        TspError: 'tsp.job.error'
      };
      const type = typeByTag[node.tagName];
      if (!type) return null;

      return {
        type: type,
        workerOnline: readBoolean(node, 'TspOnline'),
        online: readBoolean(node, 'TspOnline'),
        busy: readBoolean(node, 'TspBusy'),
        queueLength: readIntegerTag(node, 'TspQueue'),
        maxQueue: readIntegerTag(node, 'TspQueueMax'),
        matrix: readMatrix(node),
        minCost: readNumberTag(node, 'TspCost'),
        route: readNumberList(node, 'TspRoute'),
        elapsedMs: readNumberTag(node, 'TspElapsed'),
        calculations: readNumberTag(node, 'TspCalculations'),
        diskSize: readNumberTag(node, 'TspDisk'),
        message: readText(node, 'TspMessage')
      };
    }).filter(Boolean);
  }

  function readText(node, tagName) {
    const child = node.getElementsByTagName(tagName)[0];
    return child ? child.textContent : undefined;
  }

  function readNumberTag(node, tagName) {
    const value = Number(readText(node, tagName));
    return Number.isFinite(value) ? value : undefined;
  }

  function readIntegerTag(node, tagName) {
    const value = readNumberTag(node, tagName);
    return Number.isInteger(value) ? value : undefined;
  }

  function readBoolean(node, tagName) {
    const value = readText(node, tagName);
    return value === undefined ? undefined : /^(1|true|yes)$/i.test(value.trim());
  }

  function readNumberList(node, tagName) {
    const value = readText(node, tagName);
    if (!value) return undefined;
    const numbers = value.split(',').map(Number);
    return numbers.every(Number.isFinite) ? numbers : undefined;
  }

  function readMatrix(node) {
    const value = readText(node, 'TspMatrix');
    if (!value) return undefined;
    const matrix = value.split(';').map(function (row) { return row.split(',').map(Number); });
    return matrix.every(function (row) { return row.length && row.every(Number.isFinite); }) ? matrix : undefined;
  }

  function formatDuration(ms) {
    const value = Math.max(0, Number(ms) || 0);
    if (value < 1000) return `${Math.round(value)} ms`;
    if (value < 60000) return `${(value / 1000).toFixed(2)} s`;
    const minutes = Math.floor(value / 60000);
    return `${minutes}m ${((value % 60000) / 1000).toFixed(1)}s`;
  }

  function formatBytes(bytes) {
    const value = Math.max(0, Number(bytes) || 0);
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
    return `${(value / (1024 * 1024)).toFixed(2)} MB`;
  }

  elements.prepareMatrix.addEventListener('click', handlePrepareMatrix);
  elements.start.addEventListener('click', startCalculation);
  elements.cancel.addEventListener('click', cancelJob);
  elements.cityCount.addEventListener('change', function () {
    if (getMode() === 'manual') prepareMatrix();
  });
  document.querySelectorAll('input[name="matrixMode"]').forEach(function (input) {
    input.addEventListener('change', handleMatrixModeChange);
  });

  prepareMatrix();
  connect();
}());
