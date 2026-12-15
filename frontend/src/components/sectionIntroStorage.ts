const STORAGE_PREFIX = 'frame:intro:';

export const introKey = (id: string, version: number) =>
  `${STORAGE_PREFIX}${id}:v${version}`;

export const isIntroHidden = (id: string, version = 1): boolean => {
  try {
    return localStorage.getItem(introKey(id, version)) === '1';
  } catch {
    return false;
  }
};

/** Сброс всех подсказок (кнопка «Показать подсказки снова» в Настройках) */
export const resetAllIntros = (): number => {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith(STORAGE_PREFIX)) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
    return keys.length;
  } catch {
    return 0;
  }
};
