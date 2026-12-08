import { useIdleTimeout } from "./useIdleTimeout";

/** Signs the user out after a period without input, with a short warning first. */
export function IdleGuard({ minutes, onTimeout }: { minutes: number; onTimeout: () => void }) {
  const { secondsLeft, stay } = useIdleTimeout({ minutes, enabled: true, onTimeout });
  if (secondsLeft === null || secondsLeft <= 0) return null;
  return (
    <div className="overlay" style={{ zIndex: 200 }}>
      <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="idle-title" aria-describedby="idle-body" style={{ maxWidth: 440 }}>
        <h2 id="idle-title" style={{ margin: 0 }}>Still there?</h2>
        <p id="idle-body" style={{ margin: 0 }}>
          For your security you'll be signed out in {secondsLeft} second{secondsLeft === 1 ? "" : "s"} because there has been no activity.
        </p>
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
          <button className="ghost" type="button" onClick={onTimeout}>Sign out now</button>
          <button className="primary" type="button" autoFocus onClick={stay}>Stay signed in</button>
        </div>
      </div>
    </div>
  );
}
