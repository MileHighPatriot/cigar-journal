let ticker: HTMLLabelElement | null = null

/**
 * A light tick under the thumb. Android vibrates for a few milliseconds. An iPhone has no
 * vibrate call, but toggling a switch control ticks its Taptic Engine (WebKit 17.4 and up),
 * so a hidden one is kept in the document head, outside the page, and toggled. Where
 * neither works this does nothing. It never touches a save.
 */
export function haptic(): void {
  try {
    if (typeof navigator.vibrate === 'function') {
      navigator.vibrate(8)
      return
    }
    if (!ticker) {
      const input = document.createElement('input')
      input.type = 'checkbox'
      input.setAttribute('switch', '')
      ticker = document.createElement('label')
      ticker.ariaHidden = 'true'
      ticker.style.display = 'none'
      ticker.appendChild(input)
      document.head.appendChild(ticker)
    }
    ticker.click()
  } catch {
    // Touch feel is a nicety. A browser that refuses it changes nothing.
  }
}
