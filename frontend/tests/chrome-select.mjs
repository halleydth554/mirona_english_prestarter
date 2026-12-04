export async function selectOption(call, value, selector, index) {
  await value('document.querySelector(' + JSON.stringify(selector) + ').focus()');
  for (const [key, code] of [['Home', 36], ...Array.from({ length: index }, () => ['ArrowDown', 40])]) {
    const event = { key, code: key, windowsVirtualKeyCode: code };
    await call('Input.dispatchKeyEvent', { ...event, type: 'rawKeyDown' });
    await call('Input.dispatchKeyEvent', { ...event, type: 'keyUp' });
  }
}
