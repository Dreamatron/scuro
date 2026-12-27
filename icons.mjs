// The page's signs: hairlines on a 24-unit square. Text says the same through aria-label and title.

const SIGNS = {
  picture: '<path d="M13.5 5H2.5V20H20.5V11.5"/><path d="M2.5 17.5L7.5 12.5L12 17L15 14L20.5 19.5"/><path class="on" d="M5.6 7.2L10.2 9.7L5.6 12.2Z"/><path d="M19 2V8.6M15.7 5.3H22.3"/>',
  play: '<path d="M7.5 4.5L19.5 12L7.5 19.5Z"/>',
  pause: '<path d="M8.5 5V19M15.5 5V19"/>',
  again: '<path d="M19.2 12A7.2 7.2 0 1 1 16.6 6.5"/><path d="M17.2 2.4V7H12.6"/>',
  png: '<path d="M12 3V14.5M7.5 10L12 14.5L16.5 10"/><path d="M3.5 14.5V20.5H20.5V14.5"/>',
  svg: '<path d="M12 2.5V11M8.5 7.5L12 11L15.5 7.5"/><path d="M4 18.5C8.5 11.5 15.5 24.5 20 17"/><path class="on" d="M4 16.4L6.1 18.5L4 20.6L1.9 18.5ZM20 14.9L22.1 17L20 19.1L17.9 17Z"/>',
  dice: '<path d="M4 4H20V20H4Z"/><path class="on" d="M8 6.2L9.8 8L8 9.8L6.2 8ZM12 10.2L13.8 12L12 13.8L10.2 12ZM16 14.2L17.8 16L16 17.8L14.2 16Z"/>',
  eye: '<path d="M1.8 12C6 5.4 18 5.4 22.2 12C18 18.6 6 18.6 1.8 12Z"/><path d="M12 8.8L15.2 12L12 15.2L8.8 12Z"/>',
  tools: '<path d="M1 14.5C6 7.5 9.5 17.5 14.5 13.2C17.5 10.6 20 10.8 23 12.4"/><path class="on" d="M12 11.9L14.7 14.6L12 17.3L9.3 14.6Z"/><path d="M12 3V6M5.6 4.6L7.4 7M18.4 4.6L16.6 7"/>',
  reset: '<path d="M4.8 12A7.2 7.2 0 1 0 7.4 6.5"/><path d="M6.8 2.4V7H11.4"/><path class="on" d="M12 9.8L14.2 12L12 14.2L9.8 12Z"/>',
  tick: '<path d="M4 12.5L10 18.5L20.5 6"/>',
  close: '<path d="M5 5L19 19M19 5L5 19"/>',
  copy: '<path d="M8 8H20.5V20.5H8Z"/><path d="M15.5 8V3.5H3.5V15.5H8"/>',
  home: '<path d="M12 2.5L21.5 12L12 21.5L2.5 12Z"/><path class="on" d="M12 9.6L14.4 12L12 14.4L9.6 12Z"/>',
  film: '<path d="M2.5 5H21.5V19H2.5Z"/><path d="M10 9L15 12L10 15Z"/>',
  sound0: '<path d="M3 9.5H7L12 5V19L7 14.5H3Z"/><path d="M15.5 9L21.5 15M21.5 9L15.5 15"/>',
  sound1: '<path d="M3 9.5H7L12 5V19L7 14.5H3Z"/><path d="M15.4 9.2Q17.6 12 15.4 14.8M18.2 6.6Q22.2 12 18.2 17.4"/>',
  // The two ends of each slider: least, then most.
  detail0: '<path d="M3 5H21M3 12H21M3 19H21"/>',
  detail1: '<path d="M3 3H21M3 6H21M3 9H21M3 12H21M3 15H21M3 18H21M3 21H21"/>',
  contrast0: '<circle cx="12" cy="12" r="8.5"/>',
  contrast1: '<circle cx="12" cy="12" r="8.5"/><path class="on" d="M12 3.5A8.5 8.5 0 0 1 12 20.5Z"/>',
  pen0: '<path d="M5 19L19 5"/>',
  pen1: '<path d="M5 19L19 5" style="stroke-width:5"/>',
  folds0: '<path d="M3 5H21M3 9.7H21M3 14.3H21M3 19H21"/>',
  folds1: '<path d="M3 12L21 3M3 12L21 7.5M3 12H21M3 12L21 16.5M3 12L21 21"/>',
  speed0: '<path d="M9 5L16 12L9 19"/>',
  speed1: '<path d="M3 5L10 12L3 19M9 5L16 12L9 19M15 5L22 12L15 19"/>',
};

/** Put a sign on an element, in place of the one it has. */
export function sign(element, name) {
  if (element.dataset.sign === name && element.querySelector(':scope>svg')) return;
  element.dataset.sign = name;
  element.querySelector(':scope>svg')?.remove();
  element.insertAdjacentHTML('afterbegin', `<svg class="sign" viewBox="0 0 24 24" aria-hidden="true">${SIGNS[name]}</svg>`);
}
