// Applies the saved theme before the first paint, so a dark window never flashes white.
const theme = localStorage.getItem('relaymail.theme');
if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
