'use strict';

// The asset page. api(), showMessage() and the other helpers are in
// common.js. Every value from the API is written with textContent (never
// innerHTML), so text typed into a field cannot inject HTML into the page.

const tableBody = document.getElementById('assets-body');
const pageError = document.getElementById('page-error');
const addButton = document.getElementById('add-button');
const dialog = document.getElementById('asset-dialog');
const dialogTitle = document.getElementById('dialog-title');
const form = document.getElementById('asset-form');
const formError = document.getElementById('form-error');
const categorySelect = document.getElementById('categoryId');
const holderSelect = document.getElementById('holder');
const brandSuggestions = document.getElementById('brand-suggestions');
const cancelButton = document.getElementById('cancel-button');
const saveButton = document.getElementById('save-button');
const sortHeaders = [...document.querySelectorAll('th[data-sort]')];
const pagination = document.getElementById('pagination');
const pageSizeSelect = document.getElementById('page-size');
const pageStatus = document.getElementById('page-status');
const pageNumber = document.getElementById('page-number');
const firstPageButton = document.getElementById('first-page');
const previousPageButton = document.getElementById('previous-page');
const nextPageButton = document.getElementById('next-page');
const lastPageButton = document.getElementById('last-page');

const COLUMN_COUNT = 7;

/**
 * Rules for the form fields. They match the API's validation, so the form is
 * checked before anything is sent. Values are trimmed first, so a field that
 * holds only spaces counts as empty.
 */
const FIELD_RULES = {
  serialNumber: { label: 'Serial number', required: true, maxLength: 100 },
  categoryId: {
    label: 'Category',
    required: true,
    requiredMessage: 'Choose a category.',
  },
  brand: { label: 'Brand', required: true, maxLength: 100 },
  holder: {
    label: 'Held by',
    required: true,
    requiredMessage: 'Choose a location or an employee.',
  },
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

// ---------------------------------------------------------------- drop-downs

function option(value, text) {
  const element = document.createElement('option');
  element.value = value;
  element.textContent = text;
  return element;
}

async function loadCategories() {
  const categories = await api('GET', '/categories');
  const selected = categorySelect.value;
  categorySelect.replaceChildren(
    option('', 'Select a category…'),
    ...categories.map((category) =>
      option(String(category.categoryId), category.name),
    ),
  );
  categorySelect.value = selected;
}

/** The "Held by" option value for a holder: "location:2" or "employee:7". */
function holderValue(holderType, holderId) {
  return `${holderType}:${holderId}`;
}

/** Fills "Held by": the locations, then the employees an asset can be lent to. */
async function loadHolders() {
  const [locations, employees] = await Promise.all([
    api('GET', '/locations'),
    api('GET', '/employees'),
  ]);
  const selected = holderSelect.value;

  // Two employees can share a name; their IDs tell them apart.
  const nameCount = new Map();
  for (const { name } of employees) {
    nameCount.set(name, (nameCount.get(name) ?? 0) + 1);
  }
  const groups = [
    [
      'Locations',
      locations.map((l) =>
        option(holderValue('location', l.locationId), l.description),
      ),
    ],
    [
      'Employees (on loan)',
      employees.map((e) =>
        option(
          holderValue('employee', e.employeeId),
          nameCount.get(e.name) > 1 ? `${e.name} (ID ${e.employeeId})` : e.name,
        ),
      ),
    ],
  ]
    .filter(([, options]) => options.length > 0)
    .map(([label, options]) => {
      const group = document.createElement('optgroup');
      group.label = label;
      group.append(...options);
      return group;
    });

  holderSelect.replaceChildren(
    option(
      '',
      groups.length > 0
        ? 'Select a location or employee…'
        : 'None yet: add a location on the Admin page',
    ),
    ...groups,
  );
  holderSelect.value = selected;
}

// ---------------------------------------------------------------- table

/** "HQ Floor 2" for a location, "Daniel Tan (on loan)" for an employee. */
function holderText(asset) {
  if (asset.holderType === 'employee') return `${asset.holderName} (on loan)`;
  return asset.holderName;
}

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
    // No category only if it was deleted while still in use (a race).
    cell(asset.category ? asset.category.name : `Category ${asset.categoryId}`),
    cell(asset.brand),
    cell(holderText(asset)),
    cell(asset.description, 'col-description'),
    actions,
  );
  return tr;
}

/**
 * What the table shows: the assets sorted by `sort` ('category', 'brand', or
 * null for asset ID) in `order` ('asc' or 'desc'), `pageSize` to a page, page
 * `page` (from 1) of `lastPage`. The API sorts and pages, so the page holds
 * one page of assets at a time.
 */
const view = { sort: null, order: 'asc', page: 1, pageSize: 10, lastPage: 1 };

/** Counts calls to loadAssets(), so that a response overtaken by a newer one is dropped. */
let loadCount = 0;

/** Loads the page of assets `view` asks for, and draws it. */
async function loadAssets() {
  const load = ++loadCount;
  const query = new URLSearchParams({
    page: String(view.page),
    pageSize: String(view.pageSize),
  });
  if (view.sort) {
    query.set('sort', view.sort);
    query.set('order', view.order);
  }
  let assets;
  let total;
  try {
    const response = await apiResponse('GET', `/assets?${query}`);
    assets = response.data;
    const header = response.headers.get('X-Total-Count');
    total = header === null ? assets.length : Number(header);
  } catch (error) {
    if (load !== loadCount) return;
    showMessage(pageError, `Could not load assets. ${error.message}`);
    tableBody.replaceChildren(
      messageRow('Assets could not be loaded.', COLUMN_COUNT),
    );
    pagination.hidden = true;
    return;
  }
  if (load !== loadCount) return;

  view.lastPage = Math.max(1, Math.ceil(total / view.pageSize));
  if (view.page > view.lastPage) {
    // The page is gone: its assets were deleted, here or by someone else.
    view.page = view.lastPage;
    await loadAssets();
    return;
  }
  hideMessage(pageError);
  if (assets.length === 0) {
    tableBody.replaceChildren(
      messageRow('No assets yet. Click Add new to add one.', COLUMN_COUNT),
    );
  } else {
    tableBody.replaceChildren(...assets.map(assetRow));
  }
  showPagination(total, assets.length);
}

/** The bar under the table: where the page is, and the buttons to move. */
function showPagination(total, shown) {
  pagination.hidden = total === 0;
  const first = (view.page - 1) * view.pageSize + 1;
  const last = first + shown - 1;
  pageStatus.textContent =
    shown === 1 ? `${first} of ${total}` : `${first}–${last} of ${total}`;
  pageNumber.textContent = `Page ${view.page} of ${view.lastPage}`;
  firstPageButton.disabled = view.page === 1;
  previousPageButton.disabled = view.page === 1;
  nextPageButton.disabled = view.page === view.lastPage;
  lastPageButton.disabled = view.page === view.lastPage;
  pageSizeSelect.value = String(view.pageSize);
}

/**
 * Shows another page. When the button that was used turns off (Next on the
 * last page, say), the focus moves to the button that goes back the other way,
 * so a keyboard user does not lose their place.
 */
async function goToPage(page, button) {
  const hadFocus = document.activeElement === button;
  view.page = page;
  await loadAssets();
  if (hadFocus && button.disabled) {
    const back =
      button === nextPageButton || button === lastPageButton
        ? previousPageButton
        : nextPageButton;
    back.focus();
  }
}

/**
 * Marks the header the table is sorted by with aria-sort (the arrow comes from
 * CSS), and says in each header's tooltip what a click does.
 */
function showSort() {
  for (const th of sortHeaders) {
    const name = th.textContent.trim().toLowerCase();
    const button = th.querySelector('button');
    if (th.dataset.sort !== view.sort) {
      th.removeAttribute('aria-sort');
      button.title = `Sort by ${name}, A to Z`;
    } else if (view.order === 'asc') {
      th.setAttribute('aria-sort', 'ascending');
      button.title = `Sort by ${name}, Z to A`;
    } else {
      th.setAttribute('aria-sort', 'descending');
      button.title = 'Sort by ID again';
    }
  }
}

// A click sorts by the column, A to Z; the next, Z to A; the next, by ID again.
for (const th of sortHeaders) {
  th.querySelector('button').addEventListener('click', () => {
    if (view.sort !== th.dataset.sort) {
      view.sort = th.dataset.sort;
      view.order = 'asc';
    } else if (view.order === 'asc') {
      view.order = 'desc';
    } else {
      view.sort = null;
      view.order = 'asc';
    }
    view.page = 1; // the rows on every page have changed
    showSort();
    loadAssets();
  });
}

firstPageButton.addEventListener('click', () => goToPage(1, firstPageButton));
previousPageButton.addEventListener('click', () =>
  goToPage(view.page - 1, previousPageButton),
);
nextPageButton.addEventListener('click', () =>
  goToPage(view.page + 1, nextPageButton),
);
lastPageButton.addEventListener('click', () =>
  goToPage(view.lastPage, lastPageButton),
);

// Keeps the first row in view: from rows 21–30 at 10 a page, 20 a page shows
// rows 21–40 (page 2), not rows 1–20.
pageSizeSelect.addEventListener('change', () => {
  const firstRow = (view.page - 1) * view.pageSize;
  view.pageSize = Number(pageSizeSelect.value);
  view.page = Math.floor(firstRow / view.pageSize) + 1;
  loadAssets();
});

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

  // Refresh the drop-downs, so changes made on the admin page show up.
  const [categories, holders] = await Promise.allSettled([
    loadCategories(),
    loadHolders(),
  ]);
  const problems = [];
  if (categories.status === 'rejected') {
    problems.push(`Could not load categories. ${categories.reason.message}`);
  }
  if (holders.status === 'rejected') {
    problems.push(
      `Could not load locations and employees. ${holders.reason.message}`,
    );
  }
  if (problems.length > 0) showMessage(formError, problems.join('\n'));

  if (asset) {
    form.elements.serialNumber.value = asset.serialNumber;
    form.elements.categoryId.value = String(asset.categoryId);
    form.elements.brand.value = asset.brand;
    form.elements.holder.value = holderValue(asset.holderType, asset.holderId);
    form.elements.description.value = asset.description ?? '';
    editing.initial = readForm();
  } else {
    categorySelect.value = '';
    holderSelect.value = '';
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
  return Object.keys(current).some(
    (key) => current[key] !== editing.initial[key],
  );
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
  const categoryId = fieldValue('categoryId');
  // "location:2" or "employee:7"; empty when none is chosen.
  const [holderType, holderId] = fieldValue('holder').split(':');
  return {
    // The API stores the serial number and the brand in upper case, so they
    // are compared and sent that way: "dell" is no change from "DELL".
    serialNumber: fieldValue('serialNumber').toUpperCase(),
    // The API takes numbers. Empty only when nothing is chosen, and then
    // validateForm() stops the save.
    categoryId: categoryId === '' ? null : Number(categoryId),
    brand: fieldValue('brand').toUpperCase(),
    holderType: holderType || null,
    holderId: holderId === undefined ? null : Number(holderId),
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
  // Brand completes and suggests from BRANDS (brands.js): a constant, so with
  // no request to the API.
  attachAutocomplete(form.elements.brand, brandSuggestions, BRANDS);
  showSort();
  try {
    await loadCategories();
  } catch (error) {
    showMessage(pageError, `Could not load categories. ${error.message}`);
  }
  await loadAssets();
}

init();
