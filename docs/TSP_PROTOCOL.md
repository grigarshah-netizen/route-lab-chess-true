# Route Lab single-line XML protocol

The TSP page connects to `/ws`. Every message is one line with no XML declaration or line
breaks. All TSP-only element names begin with `Tsp`, so they cannot be confused with tags
used by the chess pages.

The existing VPS relay prefixes messages sent to `/cluster` with the browser connection ID.
For example, browser connection `42` reaches the Delphi worker as:

```text
42 <TspStatusRequest>1</TspStatusRequest>
```

The worker must keep that ID and prefix every reply with `42 ` as well. The relay removes the
prefix before delivering the XML to the browser.

Only one TSP calculation can be active per browser connection, so replies do not carry a
separate `TspJob` identifier.

## Page identification

Immediately after the WebSocket opens, the page sends these two single-line messages:

```xml
<Ply>2</Ply>
<TspStatusRequest>1</TspStatusRequest>
```

`Ply=2` identifies the TSP client. (`Ply=1` remains reserved for the chess-playing client.)

## Browser requests

Random job:

```xml
<TspCreate><TspMode>random</TspMode><TspCities>6</TspCities><TspMaximum>255</TspMaximum></TspCreate>
```

Manual job; rows are separated by `;` and cells by `,`:

```xml
<TspCreate><TspMode>manual</TspMode><TspCities>3</TspCities><TspMaximum>255</TspMaximum><TspMatrix>0,10,20;30,0,40;50,60,0</TspMatrix></TspCreate>
```

After the worker returns `TspAccepted` with the prepared matrix, start that calculation:

```xml
<TspStart>1</TspStart>
```

Cancel the current job for this browser connection:

```xml
<TspCancel>1</TspCancel>
```

## Worker replies

Status (`0` = false, `1` = true):

```xml
<TspStatus><TspOnline>1</TspOnline><TspBusy>0</TspBusy><TspQueue>0</TspQueue><TspQueueMax>10</TspQueueMax></TspStatus>
```

Accepted or queued (use `TspQueued` for a waiting job):

```xml
<TspAccepted><TspMatrix>0,10,20;30,0,40;50,60,0</TspMatrix></TspAccepted>
```

Started:

```xml
<TspStarted><TspMatrix>0,10,20;30,0,40;50,60,0</TspMatrix><TspElapsed>0</TspElapsed></TspStarted>
```

Improved route:

```xml
<TspProgress><TspCost>120</TspCost><TspRoute>1,2,3,1</TspRoute><TspElapsed>31</TspElapsed><TspCalculations>8</TspCalculations><TspDisk>1232</TspDisk></TspProgress>
```

Complete uses the same fields:

```xml
<TspComplete><TspCost>120</TspCost><TspRoute>1,2,3,1</TspRoute><TspElapsed>47</TspElapsed><TspCalculations>8</TspCalculations><TspDisk>1232</TspDisk></TspComplete>
```

Cancelled or failed:

```xml
<TspCancelled></TspCancelled>
<TspError><TspMessage>The calculation failed.</TspMessage></TspError>
```

The server may concatenate several complete top-level TSP elements in one WebSocket frame;
the browser processes each one. XML special characters in error messages must be escaped
(`&amp;`, `&lt;`, and so on).

## Validation

- `TspCities` is an integer from 3 through 15.
- The matrix is square and its dimensions equal `TspCities`.
- Every cell is an integer from 0 through 255; diagonal cells are zero.
- The worker validates every field again.
- Only one active or queued job is allowed per browser connection.
