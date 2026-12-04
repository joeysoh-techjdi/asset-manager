'use strict';

// The admin page: categories, employees and locations, one list at a time.
// The tabs set the URL's #hash, and the hash picks the list. Every list works
// the same way: a table, an Add / Edit dialog with one field, and Delete.
// api(), showMessage() and the other helpers are in common.js. Every value
// from the API is written with textContent (never innerHTML).

/** What differs between the lists. maxLength matches the API's rule. */
const LISTS = {
  categories: {
    title: 'Categories',
    noun: 'category',
    path: '/categories',
    idKey: 'categoryId',
    field: 'name',
    label: 'Name',
    maxLength: 50,
  },
  employees: {
    title: 'Employees',
    noun: 'employee',
    path: '/employees',
    idKey: 'employeeId',
    field: 'name',
    label: 'Name',
    maxLength: 100,
  },
  locations: {
    title: 'Locations',
    noun: 'location',
    path: '/locations',
    idKey: 'locationId',
    field: 'description',
    label: 'Description',
    maxLength: 100,
  },
};
const DEFAULT_LIST = 'categories';
const COLUMN_COUNT = 3;

const pageError = document.getElementById('page-error');
const sectionTitle = document.getElementById('section-title');
const addButton = document.getElementById('add-button');
const valueHeader = document.getElementById('value-header');
const tableBody = document.getElementById('items-body');
const dialog = document.getElementById('item-dialog');
const dialogTitle = document.getElementById('dialog-title');
const form = document.getElementById('item-form');
const valueInput = document.getElementById('value');
const valueLabel = document.getElementById('value-label');
const valueError = document.getElementById('value-error');
const formError = document.getElementById('form-error');
const cancelButton = document.getElementById('cancel-button');
const saveButton = document.getElementById('save-button');

/** The list on show: one of LISTS. */
let list = LISTS[DEFAULT_LIST];

/**
 * The item being edited, or null when the dialog is adding one: { id, initial }.
 * `initial` is the field's value as the dialog opened (trimmed), to tell
 * whether anything has changed.
 */
let editing = null;

/** True while a save request is in flight. */
let saving = false;

/** Goes up with each load, so a reply to an earlier load can be dropped. */
let loadCount = 0;

function capitalized(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// ---------------------------------------------------------------- lists

/** Shows the list the URL's #hash names (categories when it names none). */
function showList() {
  const name = location.hash.slice(1);
  list = Object.hasOwn(LISTS, name) ? LISTS[name] : LISTS[DEFAULT_LIST];

  for (const [key, entry] of Object.entries(LISTS)) {
    const tab = document.getElementById(`tab-${key}`);
    if (entry === list) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  sectionTitle.textContent = list.title;
  valueHeader.textContent = list.label;
  addButton.textContent = `+ Add ${list.noun}`;

  hideMessage(pageError);
  if (dialog.open) dialog.close(); // e.g. Back pressed while it was open
  tableBody.replaceChildren(messageRow('Loading…', COLUMN_COUNT));
  void loadItems();
}

function itemRow(shown, item) {
  const id = item[shown.idKey];
  const value = item[shown.field];

  // The ID is in the button names because two employees can share a name.
  const actions = cell('', 'col-actions');
  actions.append(
    actionButton(
      'Edit',
      `Edit ${shown.noun} ${id}: ${value}`,
      'btn btn-small',
      () => openDialog(item),
    ),
    actionButton(
      'Delete',
      `Delete ${shown.noun} ${id}: ${value}`,
      'btn btn-small btn-danger',
      () => deleteItem(shown, item),
    ),
  );

  const tr = document.createElement('tr');
  tr.append(cell(id, 'col-id'), cell(value, 'col-text'), actions);
  return tr;
}

/** Redraws the table body with the list on show. */
async function loadItems() {
  const load = ++loadCount;
  const shown = list;
  try {
    const items = await api('GET', shown.path);
    if (load !== loadCount) return; // another list, or a newer load, took over
    if (items.length === 0) {
      tableBody.replaceChildren(
        messageRow(
          `No ${shown.title.toLowerCase()} yet. Click Add ${shown.noun} to add one.`,
          COLUMN_COUNT,
        ),
      );
    } else {
      tableBody.replaceChildren(...items.map((item) => itemRow(shown, item)));
    }
  } catch (error) {
    if (load !== loadCount) return;
    showMessage(
      pageError,
      `Could not load ${shown.title.toLowerCase()}. ${error.message}`,
    );
    tableBody.replaceChildren(
      messageRow(`${shown.title} could not be loaded.`, COLUMN_COUNT),
    );
  }
}

// ---------------------------------------------------------------- dialog

function openDialog(item) {
  form.reset();
  setValueError(null);
  hideMessage(formError);
  dialogTitle.textContent = `${item ? 'Edit' : 'Add'} ${list.noun}`;
  valueLabel.textContent = list.label;
  valueInput.maxLength = list.maxLength;

  if (item) {
    valueInput.value = item[list.field];
    editing = { id: item[list.idKey], initial: valueInput.value.trim() };
  } else {
    editing = null;
  }
  updateSaveButton();

  if (!dialog.open) dialog.showModal();
  valueInput.focus();
}

/** The problem with the field, or null when it is fine. Spaces count as empty. */
function valueProblem() {
  const value = valueInput.value.trim();
  if (value === '') return `${list.label} is required.`;
  if (value.length > list.maxLength) {
    return `${list.label} must be ${list.maxLength} characters or fewer.`;
  }
  return null;
}

function setValueError(message) {
  if (message) {
    valueInput.setAttribute('aria-invalid', 'true');
    showMessage(valueError, message);
  } else {
    valueInput.removeAttribute('aria-invalid');
    hideMessage(valueError);
  }
}

/** Whether the field differs from the item as loaded (trimmed). Always true when adding. */
function hasChanges() {
  return editing === null || valueInput.value.trim() !== editing.initial;
}

/**
 * When editing, Save stays disabled until the field actually changes. It is
 * also disabled while saving, so nothing is sent twice.
 */
function updateSaveButton() {
  const nothingToSave = !hasChanges();
  saveButton.disabled = saving || nothingToSave;
  saveButton.setAttribute('aria-busy', String(saving));
  saveButton.title = nothingToSave
    ? 'Nothing to save: nothing has changed'
    : '';
}

form.addEventListener('input', () => {
  // Once the field shows an error, check it again as it changes, so the
  // message goes away as soon as it is fixed.
  if (valueInput.getAttribute('aria-invalid') === 'true') {
    setValueError(valueProblem());
  }
  updateSaveButton();
});

async function saveItem(event) {
  event.preventDefault(); // keep the dialog open until the API says it's saved
  if (saving || !hasChanges()) return; // e.g. Enter pressed with nothing changed
  hideMessage(formError);
  const problem = valueProblem();
  setValueError(problem);
  if (problem) {
    valueInput.focus();
    return;
  }

  const target = list;
  const body = { [target.field]: valueInput.value.trim() };
  saving = true;
  updateSaveButton();
  try {
    if (editing === null) await api('POST', target.path, body);
    else await api('PATCH', `${target.path}/${editing.id}`, body);
    dialog.close();
    hideMessage(pageError);
    await loadItems();
  } catch (error) {
    if (editing !== null && error.status === 404) {
      showMessage(
        formError,
        `This ${target.noun} has been deleted by someone else.`,
      );
      await loadItems(); // the table behind the dialog drops it
    } else {
      showMessage(formError, error.message);
    }
  } finally {
    saving = false;
    updateSaveButton();
  }
}

// ---------------------------------------------------------------- delete

async function deleteItem(shown, item) {
  const value = item[shown.field];
  if (!confirm(`Delete ${shown.noun} ${value}?`)) return;
  try {
    await api('DELETE', `${shown.path}/${item[shown.idKey]}`);
  } catch (error) {
    await loadItems(); // show the latest data
    // A category, employee or location that still has assets is a 409, and
    // the API's message says so.
    showMessage(
      pageError,
      error.status === 404
        ? `${capitalized(shown.noun)} ${value} has already been deleted by someone else.`
        : error.message,
    );
    return;
  }
  hideMessage(pageError);
  await loadItems();
}

// ---------------------------------------------------------------- wiring

addButton.addEventListener('click', () => openDialog(null));
cancelButton.addEventListener('click', () => dialog.close());
form.addEventListener('submit', saveItem);
// The Esc key closes the <dialog> natively, without saving.
window.addEventListener('hashchange', showList);

showList();
