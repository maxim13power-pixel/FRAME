// frontend/src/utils/sectionIntro.ts
// ⭐ №179/№465: хранилище одноразовых подсказок разделов + глобальный переключатель
// «Подсказки разделов» (Настройки). Вынесено из компонента SectionIntro, чтобы файл
// компонента экспортировал только компонент (react-refresh/only-export-components).
const STORAGE_PREFIX = 'frame:intro:';
/** Глобальный переключатель «Подсказки разделов»: '0' — скрыты во всех разделах. */
const ENABLED_KEY = `${STORAGE_PREFIX}enabled`;

export const introKey = (id: string, version: number) => `${STORAGE_PREFIX}${id}:v${version}`;

/** Включены ли подсказки разделов (по умолчанию — да). */
export const isIntrosEnabled = (): boolean => {
  try {
    return localStorage.getItem(ENABLED_KEY) !== '0';
  } catch {
    return true;
  }
};

export const isIntroHidden = (id: string, version = 1): boolean => {
  try {
    return localStorage.getItem(introKey(id, version)) === '1';
  } catch {
    return false;
  }
};

/** Сброс всех подсказок (переключатель «Подсказки разделов» в Настройках) */
export const resetAllIntros = (): number => {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith(STORAGE_PREFIX) && key !== ENABLED_KEY) keys.push(key);
    }
    keys.forEach((k) => localStorage.removeItem(k));
    return keys.length;
  } catch {
    return 0;
  }
};

/**
 * Переключатель «Подсказки разделов» из Настроек.
 * Вкл: снимаем глобальный запрет и сбрасываем закрытые подсказки (показываются заново),
 * возвращает число сброшенных подсказок. Выкл: скрываем все подсказки во всех разделах.
 */
export const setIntrosEnabled = (enabled: boolean): number => {
  try {
    if (enabled) {
      localStorage.removeItem(ENABLED_KEY);
      return resetAllIntros();
    }
    localStorage.setItem(ENABLED_KEY, '0');
    return 0;
  } catch {
    return 0;
  }
};
