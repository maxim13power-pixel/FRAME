import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
// ⭐ №396: ошибки браузера уходят в Telegram (через бэкенд); в dev выключено
import { initErrorReporter } from './utils/errorReporter'
// ⭐ №437: после тапа снимаем фокус с кнопок — браузер перестаёт оставлять свою рамку
import { installPointerFocusGuard } from './utils/pointerFocusGuard'

// ⭐ Шаг 100 (P1-8): <AuthProvider> переехал ВНУТРЬ <BrowserRouter> (см. App.tsx).
// Пока он был снаружи, внутри AuthContext не работал useNavigate → soft logout
// приходилось делать через window.location.href (жёсткая перезагрузка SPA).
// ⭐ Шаг 99 (P1-6): импорт services/axiosInterceptor не нужен — Bearer-токен и
// обработка 401 живут в едином инстансе services/api.ts

// ⭐ №396: перехват ошибок подключаем ДО рендера — иначе ошибки первого рендера теряются.
initErrorReporter();

// ⭐ №437: тап по кнопке оставлял на ней фокус, и браузер рисовал свою рамку
// (чёрную в Chrome/приложении, жёлтую в Comet). Снимаем фокус после тапа.
installPointerFocusGuard();

// ⭐ №430: Vite бросает это событие, когда lazy-чанк не загрузился (после деплоя имена
// файлов поменялись). Без обработчика — пустой экран до ручной перезагрузки.
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  const key = 'frame:chunk-reload-at';
  const last = Number(sessionStorage.getItem(key) || 0);
  if (Date.now() - last > 10000) {
    sessionStorage.setItem(key, String(Date.now()));
    window.location.reload();
  }
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
