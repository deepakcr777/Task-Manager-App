// API base URL.
//  - Served by the backend (http://localhost:4000 or one Render service): leave '' (same origin).
//  - Frontend hosted separately (GitHub Pages): set your Render URL, e.g. 'https://taskflow-api.onrender.com'
//  - Live Server on :5500 talking to a local backend: 'http://localhost:4000'
window.API_BASE = (function () {
  var h = location.hostname, p = location.port;
  if ((h === 'localhost' || h === '127.0.0.1') && p !== '4000') return 'http://localhost:4000';
  if (h.endsWith('.github.io')) return 'https://YOUR-APP-NAME.onrender.com';
  return '';
})();
