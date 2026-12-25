"use client";

import { Button, Skeleton, cn, enter } from "@dracara/ui";
import { useQuery } from "@tanstack/react-query";
import { Mail, MapPin, Printer, UserRound } from "lucide-react";
import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { LEGAL_PAGES, anchorOf, legalQuery, partsOf, versionDate, type LegalDocuments, type LegalSlug } from "@/lib/legal";

const link = "text-[#0A74A4] underline underline-offset-2 hover:opacity-80";

const plain = (node: ReactNode): string =>
  typeof node === "string" ? node : Array.isArray(node) ? node.map(plain).join("") : "";

const COMPONENTS: Components = {
  h2: ({ children }) => (
    <h2 id={anchorOf(plain(children))} className="scroll-mt-20 border-b border-border/70 pb-1.5 pt-4 text-lg font-semibold">
      {children}
    </h2>
  ),
  h3: ({ children }) => <h3 className="pt-2 text-base font-semibold">{children}</h3>,
  a: ({ href = "", children }) =>
    href.startsWith("/") ? <Link href={href} className={link}>{children}</Link> : <a href={href} className={link}>{children}</a>,
  ul: ({ children }) => <ul className="list-disc space-y-1 pl-6">{children}</ul>,
  table: ({ children }) => (
    <div className="overflow-x-auto rounded-lg border border-border/70">
      <table className="w-full text-left text-sm">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="bg-muted/50 px-3 py-2 font-medium">{children}</th>,
  td: ({ children }) => <td className="border-t border-border/60 px-3 py-2 align-top">{children}</td>,
};

export function LegalView({ slug }: { slug: LegalSlug }) {
  const { data, error, refetch } = useQuery(legalQuery);
  const title = LEGAL_PAGES.find((p) => p.slug === slug)!.title;

  return (
    <div className="min-h-screen bg-[hsl(var(--canvas))] print:bg-white">
      <header className="sticky top-0 z-10 border-b border-border bg-card/95 backdrop-blur print:hidden">
        <div className="flex flex-wrap items-center gap-x-6 px-4 lg:px-6">
          <Link href="/" className="py-3 text-[15px] font-semibold tracking-tight">Dracara Growth OS</Link>
          <nav aria-label="Legal" className="-mb-px flex gap-5 overflow-x-auto text-sm">
            {LEGAL_PAGES.map((page) => (
              <Link
                key={page.slug}
                href={`/legal/${page.slug}`}
                aria-current={page.slug === slug ? "page" : undefined}
                className={cn(
                  "whitespace-nowrap border-b-2 py-3 transition-colors",
                  page.slug === slug ? "border-[#0A74A4] font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
                )}
              >
                {page.title}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <main className="px-4 py-6 lg:px-6">
        <div className="rounded-xl border border-border/70 bg-card p-5 shadow-[0_1px_3px_rgba(15,23,42,0.06)] sm:p-8 print:border-0 print:p-0 print:shadow-none">
          {error && !data ? (
            <ErrorState error={error} what="this page" onRetry={() => void refetch()} />
          ) : !data ? (
            <div className="space-y-4" aria-busy aria-label="Loading">
              <Skeleton className="h-8 w-48" />
              {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-4 w-full max-w-3xl" />)}
            </div>
          ) : !data.published ? (
            <EmptyState title="Nothing is published here yet">
              Whoever runs this server has not said who they are. Until then there are no terms, and no privacy policy.
            </EmptyState>
          ) : slug === "contact" ? (
            <Contact legal={data} />
          ) : (
            <Text title={title} version={data.version!} text={data[slug]!} />
          )}
        </div>
      </main>
    </div>
  );
}

function Text({ title, version, text }: { title: string; version: string; text: string }) {
  const parts = partsOf(text);
  // The text comes after the page, so the browser could not go to the part in the address.
  useEffect(() => {
    if (window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, [text]);
  return (
    <div className={cn("grid grid-cols-1 gap-x-12 lg:grid-cols-[15rem_minmax(0,1fr)]", enter)}>
      <nav aria-label="On this page" className="hidden lg:block print:hidden">
        <ul className="sticky top-20 space-y-0.5 text-sm">
          {parts.map((part) => (
            <li key={part.anchor}>
              <a href={`#${part.anchor}`} className="block rounded-md px-2 py-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                {part.title}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <article className="max-w-5xl space-y-3 text-sm leading-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            <p className="text-muted-foreground">Valid from {versionDate(version)}</p>
          </div>
          <Button variant="outline" size="sm" className="print:hidden" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" /> Print or save
          </Button>
        </div>
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>{text}</ReactMarkdown>
      </article>
    </div>
  );
}

function Contact({ legal }: { legal: LegalDocuments }) {
  const mail = <a href={`mailto:${legal.email}`} className={link}>{legal.email}</a>;
  const facts = [
    { icon: MapPin, title: legal.name, text: legal.address },
    { icon: Mail, title: "Email", text: mail },
    { icon: UserRound, title: "Complaints and privacy", text: legal.officer },
  ];
  return (
    <div className={cn("space-y-6 text-sm leading-6", enter)}>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Contact</h1>
        <p className="text-muted-foreground">This is who runs Dracara Growth OS here.</p>
      </div>
      <ul className="grid gap-3 md:grid-cols-3">
        {facts.map(({ icon: Icon, title, text }) => (
          <li key={title} className="flex items-start gap-3 rounded-xl border border-border/70 p-4">
            <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 break-words"><span className="font-medium">{title}</span><br />{text}</span>
          </li>
        ))}
      </ul>
      <section className="max-w-5xl space-y-1">
        <h2 className="text-lg font-semibold">Did you get a call or an email from one of our customers?</h2>
        <p>
          The companies that use Dracara decide themselves whom they contact. Please ask that company first. If you do not know
          which one it was, or want no more calls, write to {mail} with your phone number or address, and we take care of it.
        </p>
      </section>
      <section className="max-w-5xl space-y-1">
        <h2 className="text-lg font-semibold">Report a security hole</h2>
        <p>
          Please write to {mail} before you tell others, and don&rsquo;t look at other people&rsquo;s data. We answer, fix it, and
          take no steps against anyone who reports in good faith.
        </p>
      </section>
    </div>
  );
}
