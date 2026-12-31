import { useEffect, useRef } from "react";

// Every message in the panel (card 14): one style, one place. Errors are
// announced at once (role="alert"); other messages politely (role="status").
// With onRetry, the message has its own "Try again" button. With action
// ({ label, onClick }), it offers a way forward instead, such as "Use the
// nearest street" after a click in a park. Keyboard focus moves to the
// button when the message appears, unless takeFocus is false.
/**
 * @param {{ kind?: string, text: string, onRetry?: () => void,
 *   action?: { label: string, onClick: () => void }, takeFocus?: boolean }} props
 */
export default function Message({ kind = "warn", text, onRetry, action, takeFocus = true }) {
  const button = useRef(null);

  useEffect(() => {
    if (takeFocus && (onRetry || action)) button.current?.focus();
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={`message message--${kind}`} role={kind === "error" ? "alert" : "status"}>
      <p>{text}</p>
      {onRetry && (
        <button ref={button} type="button" className="button" onClick={onRetry}>
          Try again
        </button>
      )}
      {!onRetry && action && (
        <button ref={button} type="button" className="button" onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </div>
  );
}
