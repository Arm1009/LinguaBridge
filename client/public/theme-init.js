// Applies the saved theme before first paint (avoids a light/dark flash).
try {
  var t = localStorage.getItem('lb-theme');
  if (t === 'dark' || (!t && matchMedia('(prefers-color-scheme: dark)').matches)) document.documentElement.classList.add('dark');
} catch (e) {}
