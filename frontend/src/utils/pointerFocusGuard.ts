// frontend/src/utils/pointerFocusGuard.ts
// ⭐ №437: после тапа браузер оставляет фокус на кнопке и рисует вокруг неё СВОЙ контур
// (в Chrome и установленном приложении — чёрный, в Comet — жёлтый). Это не наш CSS:
// авторские outline/box-shadow на такой контур не влияют (проверено №436), а «тап по
// пустому месту» его убирает — значит рамка привязана к фокусу.
// Поэтому после тапа снимаем фокус с кнопок (как будто тапнули в пустоту).
// Клавиатуру (Tab) и текстовые поля не трогаем — там фокус нужен.

const EDITABLE_TAGS = new Set(['input', 'textarea', 'select']);

const isEditable = (el: HTMLElement): boolean =>
  EDITABLE_TAGS.has(el.tagName.toLowerCase()) || el.isContentEditable;

/** Кнопки/ссылки, на которых браузер рисует свою рамку после тапа. */
const isButtonLike = (el: HTMLElement): boolean => {
  const tag = el.tagName.toLowerCase();
  if (tag === 'button' || tag === 'a' || tag === 'summary') return true;
  return el.getAttribute('role') === 'button';
};

/**
 * Снимает фокус, поставленный пальцем/стилусом. Фокус после тапа не нужен:
 * подсказки для клавиатуры появляются только при Tab, а «залипшая» рамка уходит.
 * Возвращает функцию отключения (для чистоты эффекта в React).
 */
export function installPointerFocusGuard(): () => void {
  if (typeof window === 'undefined') return () => undefined;

  // Окно, в котором считаем фокус «поставленным тапом» (в т.ч. возврат фокуса
  // в кнопку после закрытия диалога — это тоже следствие тапа).
  const POINTER_FOCUS_WINDOW_MS = 1500;
  let lastPointerAt = 0;

  const blurIfButton = (target: HTMLElement) => {
    if (document.activeElement === target) target.blur();
  };

  const onPointerDown = () => {
    lastPointerAt = Date.now();
  };

  const onPointerUp = () => {
    lastPointerAt = Date.now();
    // Фокус ставится на pointerdown, а клик отправляется уже после отпускания —
    // поэтому снимаем фокус в конце задачи (клик и обработчики успевают отработать).
    const active = document.activeElement;
    if (active instanceof HTMLElement && !isEditable(active) && isButtonLike(active)) {
      window.setTimeout(() => blurIfButton(active), 0);
    }
  };

  const onFocusIn = (event: FocusEvent) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (isEditable(target) || !isButtonLike(target)) return;
    const sincePointer = Date.now() - lastPointerAt;
    if (sincePointer > POINTER_FOCUS_WINDOW_MS) return; // фокус не от тапа (Tab, скрипт)
    // ⭐ №438: фокус ставится в момент касания, а клик приходит уже на отпускании.
    // Снимаем фокус на следующем кадре: браузер не успевает нарисовать рамку,
    // при этом клик и обработчики не страдают (blur не отменяет click).
    requestAnimationFrame(() => blurIfButton(target));
  };

  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('pointerup', onPointerUp, true);
  document.addEventListener('focusin', onFocusIn, true);

  return () => {
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('pointerup', onPointerUp, true);
    document.removeEventListener('focusin', onFocusIn, true);
  };
}
