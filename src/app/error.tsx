"use client";

import Link from "next/link";

import { PageMessage } from "@/components/page-message";

/** Stands in for a page that crashed while it was being shown. */
export default function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <PageMessage
      title="This page stopped working"
      actions={
        <>
          <button
            type="button"
            className="button button-primary"
            onClick={() => retry()}
          >
            Try again
          </button>
          <Link href="/library" className="button">
            Go to your library
          </Link>
        </>
      }
    >
      Your saved games are not affected.
    </PageMessage>
  );
}
