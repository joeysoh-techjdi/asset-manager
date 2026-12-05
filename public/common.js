'use strict';

// Shared by the asset page (app.js) and the admin page (admin.js), and loaded
// before them. Every value from the API is written with textContent (never
// innerHTML), so text typed into a field cannot inject HTML into the page.

/**
 * Calls the REST API, and resolves to the parsed JSON body (null for a 204).
 * On an error status, throws an Error whose message is the API's message
 * (validation errors, an array, are joined one per line), with the HTTP status
 * and the parsed body attached as `status` and `body`.
 */
async function api(method, path, body) {
  return (await apiResponse(method, path, body)).data;
}

/**
 * As api(), but resolves to { data, headers }: for the asset list, which
 * sends how many assets there are in a header.
 */
async function apiResponse(method, path, body) {
  const options = { method, headers: { Accept: 'application/json' } };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  const res = await fetch('/api' + path, options);
  if (!res.ok) {
    let message = `Request failed: ${res.status} ${res.statusText}`;
    let data = null;
    try {
      data = await res.json();
      if (Array.isArray(data.message)) message = data.message.join('\n');
      else if (data.message) message = String(data.message);
    } catch {
      // The body was not JSON; keep the status line.
    }
    const error = new Error(message);
    error.status = res.status;
    error.body = data;
    throw error;
  }
  const data = res.status === 204 ? null : await res.json();
  return { data, headers: res.headers };
}

function showMessage(element, message) {
  element.textContent = message;
  element.hidden = false;
}

function hideMessage(element) {
  element.textContent = '';
  element.hidden = true;
}

function cell(text, className) {
  const td = document.createElement('td');
  td.textContent = text == null ? '' : String(text);
  if (className) td.className = className;
  return td;
}

/** A row with one cell across the whole table, for "Loading…" and the like. */
function messageRow(text, columnCount) {
  const tr = document.createElement('tr');
  const td = cell(text, 'message-row');
  td.colSpan = columnCount;
  tr.append(td);
  return tr;
}

function actionButton(label, ariaLabel, className, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  button.setAttribute('aria-label', ariaLabel);
  button.addEventListener('click', onClick);
  return button;
}
