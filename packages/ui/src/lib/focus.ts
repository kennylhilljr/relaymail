/** For a button that goes away when it is pressed. The focus would be lost with it, so the part around it gets it. */
export function focusAround(button: Element): void {
  button.parentElement?.closest<HTMLElement>('[tabindex]')?.focus({ preventScroll: true });
}

/** The same for what stands next to the conversation. */
export function focusConversation(): void {
  document.getElementById('conversation')?.focus({ preventScroll: true });
}
