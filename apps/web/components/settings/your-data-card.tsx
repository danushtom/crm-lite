"use client";

import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from "@dracara/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Trash2, UserX } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { EntityDrawer, TextField } from "@/components/shared/entity-drawer";
import { ErrorState } from "@/components/shared/states";
import { apiDownload, apiFetch } from "@/lib/api";
import { signOut } from "@/lib/sign-out";
import { describeError, useApiMutation } from "@/lib/use-api-mutation";

type Me = { email: string | null; organization_name: string; grants_full_access: boolean };
type Departure = { alone: boolean; last_admin: boolean; heir_name: string | null };

const useMe = () => useQuery({ queryKey: ["me"], queryFn: () => apiFetch<Me>("/auth/me") });

export function DownloadOwnData() {
  const get = useApiMutation({
    errorTitle: "Could not make a copy",
    mutationFn: () => apiDownload("/auth/me/export"),
  });
  return (
    <Button variant="outline" size="sm" pending={get.isPending} onClick={() => get.mutate()}>
      {get.isPending ? null : <Download className="h-3.5 w-3.5" />} Download a copy
    </Button>
  );
}

/** The button and the panel that explains what happens. Also offered to those who don't agree
 *  to the terms, so it must not need the rest of the app. */
export function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [password, setPassword] = useState("");
  const qc = useQueryClient();
  const { data: me } = useMe();
  const departure = useQuery({
    queryKey: ["departure"],
    queryFn: () => apiFetch<Departure>("/auth/me/departure"),
    enabled: open,
    staleTime: 0,
  });
  const remove = useApiMutation({
    errorTitle: "Your account was not deleted",
    mutationFn: () => apiFetch("/auth/me/delete", { method: "POST", body: JSON.stringify({ email: typed.trim(), password }) }),
    onSuccess: () => signOut(qc),
    // Shown in the panel, next to the fields.
    onError: () => undefined,
  });
  useEffect(() => {
    if (!open) {
      setTyped("");
      setPassword("");
    }
  }, [open]);

  const standing = departure.data;
  const blocked = standing?.alone || standing?.last_admin;
  const matches = Boolean(me?.email) && typed.trim().toLowerCase() === me!.email!.toLowerCase();

  return (
    <EntityDrawer
      open={open}
      onOpenChange={setOpen}
      trigger={<Button variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive"><UserX className="h-3.5 w-3.5" /> Delete account</Button>}
      icon={UserX}
      title="Delete your account"
      submitLabel="Delete my account"
      pendingLabel="Deleting…"
      submitVariant="destructive"
      canSubmit={Boolean(standing) && !blocked && matches && password.length > 0}
      isPending={remove.isPending || remove.isSuccess}
      onSubmit={() => remove.mutate()}
    >
      {departure.error ? (
        <ErrorState error={departure.error} what="what this would mean" onRetry={() => void departure.refetch()} />
      ) : !standing ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-4 w-full" />)}</div>
      ) : standing.alone ? (
        <p className="text-sm">
          You are the only person in this workspace. Delete the workspace instead, under Settings → Workspace data. That deletes your account too.
        </p>
      ) : standing.last_admin ? (
        <p className="text-sm">
          You are the last admin, and others work here. Give someone else full access under Agents first. Then you can delete your account.
        </p>
      ) : (
        <>
          <ul className="list-disc space-y-1.5 pl-5 text-sm">
            <li>Your name, address, picture and calendar access are deleted at once.</li>
            <li>Your leads, deals and tasks go to {standing.heir_name ?? "an admin"}. What you did is shown as done by &ldquo;Deleted user&rdquo;.</li>
            <li>Appointments that came from your own calendar are deleted here, but not in Google.</li>
            <li>This can&rsquo;t be undone. Download a copy first if you want to keep something.</li>
          </ul>
          <TextField id="leave-email" label={`Type ${me?.email ?? "your email address"} to confirm`} value={typed} onChange={setTyped} autoComplete="off" autoCapitalize="none" spellCheck={false} required />
          <TextField id="leave-password" label="Your password" type="password" value={password} onChange={setPassword} autoComplete="current-password" required error={remove.error ? describeError(remove.error) : null} />
        </>
      )}
    </EntityDrawer>
  );
}

export function YourDataCard() {
  const qc = useQueryClient();
  const preferences = useQuery({
    queryKey: ["preferences"],
    queryFn: () => apiFetch<{ wants_daily_brief: boolean }>("/auth/me/preferences"),
  });
  const { data: me } = useMe();
  const change = useApiMutation<unknown, boolean, () => void>({
    errorTitle: "Could not save that",
    mutationFn: (wants_daily_brief) => apiFetch("/auth/me/preferences", { method: "PATCH", body: JSON.stringify({ wants_daily_brief }) }),
    onMutate: (wants_daily_brief) => {
      const before = qc.getQueryData(["preferences"]);
      qc.setQueryData(["preferences"], { wants_daily_brief });
      return () => qc.setQueryData(["preferences"], before);
    },
  });
  return (
    <Card id="emails">
      <CardHeader>
        <CardTitle className="text-base">Your data</CardTitle>
        <CardDescription>
          What we do with it is in the <Link href="/legal/privacy" className="underline underline-offset-4 hover:text-foreground">privacy policy</Link>.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {me?.grants_full_access ? (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-[#0A1128]"
              disabled={!preferences.data}
              checked={preferences.data?.wants_daily_brief ?? true}
              onChange={(e) => change.mutate(e.target.checked)}
            />
            <span>Email me a brief every morning <span className="block text-muted-foreground">Follow-ups and new leads of the day. Only admins get it.</span></span>
          </label>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <DownloadOwnData />
          <DeleteAccount />
        </div>
      </CardContent>
    </Card>
  );
}

/** For admins: taking the whole workspace along, and deleting it. */
export function WorkspaceDataCard() {
  const { data: me } = useMe();
  const get = useApiMutation({
    errorTitle: "Could not export the workspace",
    mutationFn: () => apiDownload("/organizations/me/export"),
  });
  if (!me?.grants_full_access) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Workspace data</CardTitle>
        <CardDescription>Everything your team has here: a table for each kind of record, and all files.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" pending={get.isPending} onClick={() => get.mutate()}>
          {get.isPending ? null : <Download className="h-3.5 w-3.5" />} {get.isPending ? "Collecting everything…" : "Export workspace"}
        </Button>
        <DeleteWorkspace name={me.organization_name} />
      </CardContent>
    </Card>
  );
}

function DeleteWorkspace({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [password, setPassword] = useState("");
  const qc = useQueryClient();
  const remove = useApiMutation({
    errorTitle: "The workspace was not deleted",
    mutationFn: () => apiFetch("/organizations/me/delete", { method: "POST", body: JSON.stringify({ name: typed.trim(), password }) }),
    onSuccess: () => signOut(qc),
    onError: () => undefined,
  });
  useEffect(() => {
    if (!open) {
      setTyped("");
      setPassword("");
    }
  }, [open]);
  return (
    <EntityDrawer
      open={open}
      onOpenChange={setOpen}
      trigger={<Button variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /> Delete workspace</Button>}
      icon={Trash2}
      title={`Delete ${name}`}
      submitLabel="Delete everything"
      pendingLabel="Deleting…"
      submitVariant="destructive"
      canSubmit={typed.trim().toLowerCase() === name.trim().toLowerCase() && password.length > 0}
      isPending={remove.isPending || remove.isSuccess}
      onSubmit={() => remove.mutate()}
    >
      <ul className="list-disc space-y-1.5 pl-5 text-sm">
        <li>Everyone on your team is locked out at once, and their accounts are deleted.</li>
        <li>All companies, contacts, leads, deals, files, calls and recordings are deleted right after.</li>
        <li>Your plan is cancelled, and nothing more is charged.</li>
        <li className="font-medium text-destructive">Nobody can bring any of it back. Export the workspace first if you might need it.</li>
      </ul>
      <TextField id="close-name" label={`Type ${name} to confirm`} value={typed} onChange={setTyped} autoComplete="off" required />
      <TextField id="close-password" label="Your password" type="password" value={password} onChange={setPassword} autoComplete="current-password" required error={remove.error ? describeError(remove.error) : null} />
    </EntityDrawer>
  );
}
