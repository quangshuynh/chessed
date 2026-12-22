import Link from "next/link";

import { PageMessage } from "@/components/page-message";

export default function NotFound() {
  return (
    <PageMessage
      tone="missing"
      actions={
        <>
          <Link href="/" className="button button-primary">
            Open a game
          </Link>
          <Link href="/library" className="button">
            Go to your library
          </Link>
        </>
      }
    >
      There is no page at this address.
    </PageMessage>
  );
}
