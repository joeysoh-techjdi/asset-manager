'use strict';

// Every value from the API is written with textContent (never innerHTML), so
// text typed into a field cannot inject HTML into the page.

const tableBody = document.getElementById('assets-body');
const pageError = document.getElementById('page-error');
const addButton = document.getElementById('add-button');
const dialog = document.getElementById('asset-dialog');
const dialogTitle = document.getElementById('dialog-title');
const form = document.getElementById('asset-form');
const formError = document.getElementById('form-error');
const categorySelect = document.getElementById('categoryCode');
const cancelButton = document.getElementById('cancel-button');
const saveButton = document.getElementById('save-button');

const COLUMN_COUNT = 7;

/**
 * Rules for the form fields. They match the API's validation, so the form is
 * checked before anything is sent. Values are trimmed first, so a field that
 * holds only spaces counts as empty.
 */
const FIELD_RULES = {
  serialNumber: { label: 'Serial number', required: true, maxLength: 100 },
  categoryCode: {
    label: 'Category',
    required: true,
    requiredMessage: 'Choose a category.',
  },
  brand: { label: 'Brand', required: true, maxLength: 100 },
  location: { label: 'Location', required: true, maxLength: 100 },
  description: { label: 'Description', required: false, maxLength: 500 },
};
const FIELD_NAMES = Object.keys(FIELD_RULES);

/**
 * The asset being edited, or null when the dialog is adding a new one:
 * { assetId, version, initial }. The version is sent back with the update, and
 * the API rejects it if someone else has changed the asset since it was loaded.
 * `initial` holds the form's values as the dialog opened, to tell whether
 * anything has changed.
 */
let editing = null;

/** True while a save request is in flight. */
let saving = false;

// ---------------------------------------------------------------- API

/**
 * Calls the REST API. On an error status, throws an Error whose message is the
 * API's message (validation errors, an array, are joined one per line), with
 * the HTTP status and the parsed body attached as `status` and `body`.
 */
async function api(method, path, body) {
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
  return res.status === 204 ? null : res.json();
}

// ---------------------------------------------------------------- helpers

function categoryLabel(category) {
  return `${category.name} (${category.code})`;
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

function messageRow(text) {
  const tr = document.createElement('tr');
  const td = cell(text, 'message-row');
  td.colSpan = COLUMN_COUNT;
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

// ---------------------------------------------------------------- categories

async function loadCategories() {
  const categories = await api('GET', '/categories');
  const selected = categorySelect.value;

  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = 'Select a category…';

  const options = categories.map((category) => {
    const option = document.createElement('option');
    option.value = category.code;
    option.textContent = categoryLabel(category);
    return option;
  });

  categorySelect.replaceChildren(placeholder, ...options);
  categorySelect.value = selected;
}

// ---------------------------------------------------------------- table

function assetRow(asset) {
  const tr = document.createElement('tr');

  const actions = cell('', 'col-actions');
  actions.append(
    actionButton(
      'Edit',
      `Edit asset ${asset.serialNumber}`,
      'btn btn-small',
      () => openDialog(asset),
    ),
    actionButton(
      'Delete',
      `Delete asset ${asset.serialNumber}`,
      'btn btn-small btn-danger',
      () => deleteAsset(asset),
    ),
  );

  tr.append(
    cell(asset.assetId, 'col-id'),
    cell(asset.serialNumber),
    cell(asset.category ? categoryLabel(asset.category) : asset.categoryCode),
    cell(asset.brand),
    cell(asset.location),
    cell(asset.description, 'col-description'),
    actions,
  );
  return tr;
}

async function loadAssets() {
  try {
    const assets = await api('GET', '/assets');
    hideMessage(pageError);
    if (assets.length === 0) {
      tableBody.replaceChildren(
        messageRow('No assets yet. Click Add new to add one.'),
      );
    } else {
      tableBody.replaceChildren(...assets.map(assetRow));
    }
  } catch (error) {
    showMessage(pageError, `Could not load assets. ${error.message}`);
    tableBody.replaceChildren(messageRow('Assets could not be loaded.'));
  }
}

// ---------------------------------------------------------------- validation

function fieldValue(name) {
  return form.elements[name].value.trim();
}

/** The problem with one field, or null when it is fine. */
function fieldProblem(name) {
  const rule = FIELD_RULES[name];
  const value = fieldValue(name);
  if (rule.required && value === '') {
    return rule.requiredMessage ?? `${rule.label} is required.`;
  }
  if (rule.maxLength && value.length > rule.maxLength) {
    return `${rule.label} must be ${rule.maxLength} characters or fewer.`;
  }
  return null;
}

function setFieldError(name, message) {
  const field = form.elements[name];
  const error = document.getElementById(`${name}-error`);
  if (message) {
    field.setAttribute('aria-invalid', 'true');
    showMessage(error, message);
  } else {
    field.removeAttribute('aria-invalid');
    hideMessage(error);
  }
}

function clearFieldErrors() {
  for (const name of FIELD_NAMES) setFieldError(name, null);
}

/**
 * Checks every field and shows each problem next to its field. Returns true
 * when the form can be sent; otherwise focuses the first field to fix.
 */
function validateForm() {
  let firstInvalid = null;
  for (const name of FIELD_NAMES) {
    const problem = fieldProblem(name);
    setFieldError(name, problem);
    if (problem && !firstInvalid) firstInvalid = form.elements[name];
  }
  if (firstInvalid) firstInvalid.focus();
  return firstInvalid === null;
}

// Once a field shows an error, check it again as it changes, so the message
// goes away as soon as it is fixed. Fields without an error are left alone
// until the next Save.
for (const name of FIELD_NAMES) {
  const field = form.elements[name];
  const recheck = () => {
    if (field.getAttribute('aria-invalid') === 'true') {
      setFieldError(name, fieldProblem(name));
    }
  };
  field.addEventListener('input', recheck);
  field.addEventListener('change', recheck);
}

// ---------------------------------------------------------------- dialog

async function openDialog(asset) {
  form.reset();
  clearFieldErrors();
  hideMessage(formError);
  editing = asset
    ? { assetId: asset.assetId, version: asset.version, initial: null }
    : null;
  dialogTitle.textContent = asset ? 'Edit asset' : 'Add asset';

  // Refresh the drop-down, so categories added in Swagger UI show up.
  try {
    await loadCategories();
  } catch (error) {
    showMessage(formError, `Could not load categories. ${error.message}`);
  }

  if (asset) {
    form.elements.serialNumber.value = asset.serialNumber;
    form.elements.categoryCode.value = asset.categoryCode;
    form.elements.brand.value = asset.brand;
    form.elements.location.value = asset.location;
    form.elements.description.value = asset.description ?? '';
    editing.initial = readForm();
  } else {
    categorySelect.value = '';
  }
  updateSaveButton();

  if (!dialog.open) dialog.showModal();
  form.elements.serialNumber.focus();
}

/**
 * Whether the form differs from the asset as it was loaded. Values are
 * compared as they would be sent (trimmed, empty description = null), so
 * adding a trailing space is not a change. Always true when adding.
 */
function hasChanges() {
  if (editing === null || editing.initial === null) return true;
  const current = readForm();
  return FIELD_NAMES.some((name) => current[name] !== editing.initial[name]);
}

/**
 * When editing, Save stays disabled until a field actually changes, so an
 * update with nothing in it cannot be sent. It is also disabled while saving.
 */
function updateSaveButton() {
  const nothingToSave = !hasChanges();
  saveButton.disabled = saving || nothingToSave;
  saveButton.setAttribute('aria-busy', String(saving));
  saveButton.title = nothingToSave
    ? 'Nothing to save: no field has changed'
    : '';
}

// Inputs and selects bubble their events up to the form.
form.addEventListener('input', updateSaveButton);
form.addEventListener('change', updateSaveButton);

function readForm() {
  return {
    serialNumber: fieldValue('serialNumber'),
    categoryCode: fieldValue('categoryCode'),
    brand: fieldValue('brand'),
    location: fieldValue('location'),
    // An empty description is stored as null (and clears it when editing).
    description: fieldValue('description') || null,
  };
}

async function saveAsset(event) {
  event.preventDefault(); // keep the dialog open until the API says it's saved
  if (saving || !hasChanges()) return; // e.g. Enter pressed with nothing changed
  hideMessage(formError);
  if (!validateForm()) return; // nothing is sent until every field is valid

  saving = true;
  updateSaveButton();
  try {
    if (editing === null) {
      await api('POST', '/assets', readForm());
    } else {
      await api('PATCH', `/assets/${editing.assetId}`, {
        ...readForm(),
        version: editing.version,
      });
    }
    dialog.close();
    await loadAssets();
  } catch (error) {
    showMessage(formError, saveErrorMessage(error));
    // The asset was changed or deleted by someone else: refresh the table, so
    // opening it again loads the latest version.
    if (error.status === 404 || error.status === 409) await loadAssets();
  } finally {
    saving = false;
    updateSaveButton();
  }
}

function saveErrorMessage(error) {
  if (error.body && error.body.currentVersion !== undefined) {
    return (
      'Someone else changed this asset after you opened it, so your changes ' +
      'were not saved. Click Cancel, then Edit to load the latest version.'
    );
  }
  if (editing !== null && error.status === 404) {
    return 'This asset has been deleted by someone else.';
  }
  return error.message;
}

// ---------------------------------------------------------------- delete

async function deleteAsset(asset) {
  if (!confirm(`Delete asset ${asset.serialNumber}?`)) return;
  try {
    // The version the table showed: the API refuses the delete if someone
    // else has updated the asset since.
    await api(
      'DELETE',
      `/assets/${asset.assetId}?version=${encodeURIComponent(asset.version)}`,
    );
  } catch (error) {
    await loadAssets(); // show the latest data (this also clears the banner)
    showMessage(pageError, deleteErrorMessage(asset, error));
    return;
  }
  await loadAssets();
}

function deleteErrorMessage(asset, error) {
  if (error.body && error.body.currentVersion !== undefined) {
    return (
      `Asset ${asset.serialNumber} was not deleted: it has been updated by ` +
      'someone else since the table was loaded. The table now shows the ' +
      'latest version. Check it, then delete it again if you still want to.'
    );
  }
  if (error.status === 404) {
    return `Asset ${asset.serialNumber} has already been deleted by someone else.`;
  }
  return error.message;
}

// ---------------------------------------------------------------- wiring

addButton.addEventListener('click', () => openDialog(null));
cancelButton.addEventListener('click', () => dialog.close());
form.addEventListener('submit', saveAsset);
// The Esc key closes the <dialog> natively, without saving.

async function init() {
  try {
    await loadCategories();
  } catch (error) {
    showMessage(pageError, `Could not load categories. ${error.message}`);
  }
  await loadAssets();
}

init();
