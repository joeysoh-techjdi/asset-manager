'use strict';

// A text field that completes what is typed from a fixed list of words, and
// lists the words that match: the asset form's Brand, with the brands in
// brands.js. It follows the WAI-ARIA combobox pattern with
// aria-autocomplete="both": index.html gives the field and its list their
// roles, and attachAutocomplete() adds the behaviour.
//
// As a letter is typed at the end of the field:
// - The first word that starts with the text fills in the rest of it. The
//   added letters are selected, so they show highlighted and the next letter
//   typed replaces them. What was typed stays as typed, at the start: letters
//   are only ever added on the right. Backspace or Delete removes the added
//   letters, and adds none back.
// - The list shows the words that contain the text: first those that start
//   with it, then those that have it further in, each group in list order.
//
// Down and Up move through the list (opening it if it is closed; with the
// field empty, it holds every word) and put the word moved to in the field;
// Enter then takes it, without submitting the form. Otherwise Enter submits
// the form as usual, with what the field holds. A click on a word takes it.
// Esc closes the list and removes added letters that are still highlighted;
// it does not close the dialog, a second Esc does. Tab, or leaving the field
// any other way, keeps what it holds. When that is one of the words in other
// capitals ("lenovo"), leaving the field or pressing Enter gives it the word's
// own spelling ("Lenovo").
//
// Whenever this code changes the field's value, it fires a "change" event, so
// the page sees the change. Words are written into the list with textContent.

/**
 * @param {HTMLInputElement} input the text field (role="combobox")
 * @param {HTMLElement} listbox the list under it (role="listbox"), hidden
 * @param {readonly string[]} words in the order to list them
 */
function attachAutocomplete(input, listbox, words) {
  /** The words the list shows. */
  let shown = [];
  /** The index in `shown` of the word moved to with Down or Up, or -1. */
  let active = -1;
  /** The letters last added to what was typed, as { typed, value }, or null. */
  let completion = null;

  /** The words that contain `text`: those that start with it first. */
  function matching(text) {
    const wanted = text.toLowerCase();
    const starting = [];
    const containing = [];
    for (const word of words) {
      const lower = word.toLowerCase();
      if (lower.startsWith(wanted)) starting.push(word);
      else if (lower.includes(wanted)) containing.push(word);
    }
    return [...starting, ...containing];
  }

  /** Sets the field's value, and tells the page. */
  function setValue(value) {
    if (input.value === value) return;
    input.value = value;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  /** Shows these words in the list; with none, closes it. */
  function show(list) {
    shown = list;
    active = -1;
    listbox.replaceChildren(
      ...list.map((word, index) => {
        const option = document.createElement('li');
        option.id = `${listbox.id}-${index}`;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        option.textContent = word;
        return option;
      }),
    );
    listbox.hidden = list.length === 0;
    listbox.scrollTop = 0;
    input.setAttribute('aria-expanded', String(list.length > 0));
    input.removeAttribute('aria-activedescendant');
  }

  function close() {
    show([]);
  }

  /**
   * Highlights the word at `index` in the list. `moved`: it was moved to with
   * Down or Up, so it becomes the active option and is scrolled into view.
   */
  function highlight(index, moved) {
    [...listbox.children].forEach((option, i) => {
      option.setAttribute('aria-selected', String(i === index));
    });
    active = moved ? index : -1;
    if (!moved) {
      input.removeAttribute('aria-activedescendant');
      return;
    }
    const option = listbox.children[index];
    input.setAttribute('aria-activedescendant', option.id);
    // Scrolls the list only, not the dialog or the page around it.
    const bottom = option.offsetTop + option.offsetHeight;
    if (option.offsetTop < listbox.scrollTop) {
      listbox.scrollTop = option.offsetTop;
    } else if (bottom > listbox.scrollTop + listbox.clientHeight) {
      listbox.scrollTop = bottom - listbox.clientHeight;
    }
  }

  /** Puts a word in the field, with the caret after it, and closes the list. */
  function take(word) {
    completion = null;
    setValue(word);
    input.setSelectionRange(word.length, word.length);
    close();
  }

  /** When the field holds one of the words in other capitals, spells it as the word. */
  function respell() {
    const text = input.value.trim().toLowerCase();
    const word = words.find((candidate) => candidate.toLowerCase() === text);
    if (word) setValue(word);
  }

  input.addEventListener('input', (event) => {
    completion = null;
    const typed = input.value;
    const list = typed === '' ? [] : matching(typed);
    // A word typed in full, and no other word has it: nothing to suggest.
    if (list.length === 1 && list[0].toLowerCase() === typed.toLowerCase()) {
      close();
      return;
    }
    show(list);

    // Letters are added only after a letter typed at the end: not after
    // deleting, pasting, or typing in the middle.
    const atEnd =
      input.selectionStart === typed.length &&
      input.selectionEnd === typed.length;
    if (event.inputType !== 'insertText' || event.isComposing || !atEnd) {
      return;
    }
    const best = list[0];
    if (!best || !best.toLowerCase().startsWith(typed.toLowerCase())) return;
    highlight(0, false);
    if (best.length === typed.length) return; // typed in full
    completion = { typed, value: typed + best.slice(typed.length) };
    setValue(completion.value);
    input.setSelectionRange(typed.length, completion.value.length);
  });

  input.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) {
      return;
    }
    const open = !listbox.hidden;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        if (!open) show(matching(input.value));
        if (shown.length === 0) return;
        event.preventDefault(); // the caret stays at the end
        const last = shown.length - 1;
        let next;
        if (event.key === 'ArrowDown') {
          next = active === -1 || active === last ? 0 : active + 1;
        } else {
          next = active <= 0 ? last : active - 1;
        }
        highlight(next, true);
        completion = null;
        setValue(shown[next]);
        input.setSelectionRange(input.value.length, input.value.length);
        return;
      }
      case 'Enter':
        if (open && active !== -1) {
          event.preventDefault(); // takes the word, and does not submit
          take(shown[active]);
          return;
        }
        close();
        respell(); // and Enter submits the form as usual
        return;
      case 'Escape': {
        if (!open) return; // the dialog closes as usual
        event.preventDefault(); // closes the list, not the dialog
        const stillAdded =
          completion !== null &&
          input.value === completion.value &&
          input.selectionStart === completion.typed.length &&
          input.selectionEnd === completion.value.length;
        if (stillAdded) setValue(completion.typed);
        completion = null;
        close();
        return;
      }
    }
  });

  input.addEventListener('blur', () => {
    completion = null;
    close();
    respell();
  });

  // The field keeps the focus, so the list is still open for the click.
  listbox.addEventListener('mousedown', (event) => event.preventDefault());
  listbox.addEventListener('click', (event) => {
    const option = event.target.closest('[role="option"]');
    if (option) take(shown[[...listbox.children].indexOf(option)]);
  });

  input.form?.addEventListener('reset', () => {
    completion = null;
    close();
  });
}
