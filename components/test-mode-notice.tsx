import type { ReactNode } from "react";

/**
 * Shown wherever a shopper could mistake a test order for a real one.
 * Every order is a test order until live orders are supported.
 */
export default function TestModeNotice({ children }: { children: ReactNode }) {
  return (
    <p className="test-notice">
      <strong>Test mode</strong>
      {children}
    </p>
  );
}
