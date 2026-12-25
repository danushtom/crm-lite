import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LegalView } from "@/components/legal/legal-view";
import { LEGAL_PAGES } from "@/lib/legal";

type Props = { params: Promise<{ page: string }> };

export function generateStaticParams() {
  return LEGAL_PAGES.map(({ slug }) => ({ page: slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { page } = await params;
  const title = LEGAL_PAGES.find((p) => p.slug === page)?.title;
  return title ? { title: `${title} · Dracara Growth OS`, description: undefined } : {};
}

/** The terms and everything else that has to be easy to find, signed in or not. */
export default async function LegalPage({ params }: Props) {
  const { page } = await params;
  const known = LEGAL_PAGES.find((p) => p.slug === page);
  if (!known) notFound();
  return <LegalView slug={known.slug} />;
}
