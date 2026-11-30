import { useEffect, useMemo, useState } from 'react';
import { useDispatch } from 'react-redux';
import {
  Check,
  Copy,
  KeyRound,
  Link2,
  Mail,
  ShieldCheck,
  UserCog,
  UserPlus,
  Users,
  UserX,
} from 'lucide-react';
import { Card, CardHeader } from '../components/ui/Card.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Badge, RoleBadge, StatusBadge } from '../components/ui/Badge.jsx';
import { Input, SearchInput, Select } from '../components/ui/Form.jsx';
import { EmptyState, ErrorState, InlineNotice, TableSkeleton } from '../components/ui/Feedback.jsx';
import { Avatar, PageHeader, Pagination } from '../components/ui/DataDisplay.jsx';
import { ConfirmDialog, Modal } from '../components/ui/Modal.jsx';
import {
  useForcePasswordResetMutation,
  useGetRoleMatrixQuery,
  useGetUsersQuery,
  useInviteUserMutation,
  useResendInviteMutation,
  useRevokeUserSessionsMutation,
  useUpdateUserMutation,
} from '../store/api/nexusApi.js';
import { useDebounced } from '../hooks/useDebounced.js';
import { useAuth } from '../hooks/useAuth.js';
import { PERMISSIONS } from '../lib/permissions.js';
import {
  cn,
  errorMessage,
  formatDateTime,
  relativeTime,
  roleLabels,
  smartTime,
  titleCase,
} from '../lib/utils.js';
import { pushToast } from '../store/uiSlice.js';

const rank = { super_admin: 3, admin: 2, operator: 1, viewer: 0 };

const roleDescriptions = {
  super_admin: 'Full control including audit exports, administrators and workspace settings.',
  admin: 'Manages the fleet, rules, operators and settings — but not peers or Super Admins.',
  operator: 'Runs devices, rules and simulations, and acknowledges alerts.',
  viewer: 'Read-only access to dashboards, telemetry, alerts, analytics and exports.',
};

const roleTones = {
  super_admin: 'bg-ink text-white',
  admin: 'bg-flame text-ink',
  operator: 'bg-gold text-ink',
  viewer: 'bg-mist text-ink',
};

const emptyInvite = { name: '', email: '', role: 'operator' };

function LinkPanel({ title, description, url, onCopy }) {
  return (
    <InlineNotice tone="success" icon={Link2} title={title}>
      <p>{description}</p>
      <div className="mt-2 flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-lg bg-white/70 px-2.5 py-1.5 font-mono text-[10.5px] text-[#15724a]">
          {url}
        </code>
        <Button size="sm" variant="outline" icon={Copy} onClick={() => onCopy(url)}>
          Copy
        </Button>
      </div>
    </InlineNotice>
  );
}

export default function UsersPage() {
  const dispatch = useDispatch();
  const { user: actor, can } = useAuth();
  const canWrite = can(PERMISSIONS.USERS_WRITE);

  const [search, setSearch] = useState('');
  const debounced = useDebounced(search, 350);
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteForm, setInviteForm] = useState(emptyInvite);
  const [inviteError, setInviteError] = useState('');
  const [inviteResult, setInviteResult] = useState(null);

  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState({
    name: '',
    role: 'viewer',
    status: 'active',
    timezone: 'UTC',
  });
  const [editError, setEditError] = useState('');

  const [revokeTarget, setRevokeTarget] = useState(null);
  const [resetTarget, setResetTarget] = useState(null);
  const [credential, setCredential] = useState(null);

  const usersQuery = useGetUsersQuery({
    page,
    limit: 20,
    search: debounced || undefined,
    role: role || undefined,
    status: status || undefined,
    sort: '-createdAt',
  });
  const matrixQuery = useGetRoleMatrixQuery();

  const [inviteUser, { isLoading: inviting }] = useInviteUserMutation();
  const [updateUser, { isLoading: updating }] = useUpdateUserMutation();
  const [resendInvite] = useResendInviteMutation();
  const [revokeSessions, { isLoading: revoking }] = useRevokeUserSessionsMutation();
  const [forceReset, { isLoading: resetting }] = useForcePasswordResetMutation();

  useEffect(() => setPage(1), [debounced, role, status]);

  const users = usersQuery.data?.data ?? [];
  const meta = usersQuery.data?.meta;
  const matrix = useMemo(() => matrixQuery.data?.roles ?? [], [matrixQuery.data]);
  const totalUsers = useMemo(
    () => matrix.reduce((sum, entry) => sum + (entry.users ?? 0), 0),
    [matrix]
  );

  const assignableRoles = useMemo(() => {
    if (actor?.role === 'super_admin') return ['super_admin', 'admin', 'operator', 'viewer'];
    return ['operator', 'viewer'];
  }, [actor?.role]);

  const canManage = (target) => {
    if (!canWrite || !target) return false;
    if (target.id === actor?.id) return false;
    return actor?.role === 'super_admin' || rank[target.role] < rank[actor?.role ?? 'viewer'];
  };

  const copyLink = async (url) => {
    try {
      await navigator.clipboard.writeText(url);
      dispatch(pushToast({ title: 'Link copied', message: 'Paste it into a secure channel.' }));
    } catch {
      dispatch(
        pushToast({
          title: 'Copy failed',
          message: 'Select the link and copy it manually.',
          tone: 'danger',
        })
      );
    }
  };

  const openInvite = () => {
    setInviteForm(emptyInvite);
    setInviteError('');
    setInviteResult(null);
    setInviteOpen(true);
  };

  const submitInvite = async (event) => {
    event.preventDefault();
    setInviteError('');
    if (inviteForm.name.trim().length < 2) {
      setInviteError('Enter the person’s full name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteForm.email)) {
      setInviteError('Enter a valid work email address.');
      return;
    }
    try {
      const result = await inviteUser({
        name: inviteForm.name.trim(),
        email: inviteForm.email.trim(),
        role: inviteForm.role,
      }).unwrap();
      setInviteResult(result);
      dispatch(
        pushToast({
          title: 'Invitation sent',
          message: result.emailSent
            ? `${result.user.email} will receive an email.`
            : 'Email is not configured — share the invite link securely.',
        })
      );
    } catch (requestError) {
      setInviteError(errorMessage(requestError, 'Unable to invite this user.'));
    }
  };

  const openEdit = (target) => {
    setEditTarget(target);
    setEditForm({
      name: target.name,
      role: target.role,
      status: target.status,
      timezone: target.timezone ?? 'UTC',
    });
    setEditError('');
  };

  const submitEdit = async (event) => {
    event.preventDefault();
    if (!editTarget) return;
    setEditError('');
    if (editForm.name.trim().length < 2) {
      setEditError('The name must be at least two characters.');
      return;
    }
    try {
      await updateUser({
        id: editTarget.id,
        name: editForm.name.trim(),
        role: editForm.role,
        status: editForm.status,
        timezone: editForm.timezone,
      }).unwrap();
      dispatch(pushToast({ title: 'User updated', message: editTarget.email }));
      setEditTarget(null);
    } catch (requestError) {
      setEditError(errorMessage(requestError, 'Unable to update this user.'));
    }
  };

  const onResend = async (target) => {
    try {
      const result = await resendInvite(target.id).unwrap();
      if (result.inviteUrl) {
        setCredential({
          title: 'Invitation link regenerated',
          description: `Share this single-use link with ${target.email}. The previous link is now invalid.`,
          url: result.inviteUrl,
        });
      } else {
        dispatch(pushToast({ title: 'Invitation resent', message: target.email }));
      }
    } catch (requestError) {
      dispatch(
        pushToast({ title: 'Resend failed', message: errorMessage(requestError), tone: 'danger' })
      );
    }
  };

  const onRevoke = async () => {
    if (!revokeTarget) return;
    try {
      await revokeSessions(revokeTarget.id).unwrap();
      dispatch(
        pushToast({
          title: 'Sessions revoked',
          message: `${revokeTarget.email} must sign in again.`,
        })
      );
      setRevokeTarget(null);
    } catch (requestError) {
      dispatch(
        pushToast({ title: 'Revoke failed', message: errorMessage(requestError), tone: 'danger' })
      );
    }
  };

  const onForceReset = async () => {
    if (!resetTarget) return;
    try {
      const result = await forceReset(resetTarget.id).unwrap();
      setResetTarget(null);
      if (result.resetUrl) {
        setCredential({
          title: 'Password reset link generated',
          description: `Share this single-use link with ${resetTarget.email}. It expires shortly.`,
          url: result.resetUrl,
        });
      } else {
        dispatch(pushToast({ title: 'Reset email sent', message: resetTarget.email }));
      }
    } catch (requestError) {
      dispatch(
        pushToast({ title: 'Reset failed', message: errorMessage(requestError), tone: 'danger' })
      );
    }
  };

  const filtersActive = Boolean(search || role || status);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Administration"
        title="Team & roles"
        description="Invite teammates, assign one of four fixed roles and keep access aligned with responsibilities."
        actions={
          canWrite ? (
            <Button icon={UserPlus} onClick={openInvite}>
              Invite user
            </Button>
          ) : null
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {matrix.map((entry) => (
          <div
            key={entry.role}
            className={cn(
              'rounded-2xl border p-4 shadow-card',
              entry.role === 'super_admin'
                ? 'border-ink bg-ink text-white'
                : 'border-line/70 bg-white'
            )}
          >
            <div className="flex items-center justify-between">
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-[9.5px] font-extrabold tracking-wide uppercase',
                  roleTones[entry.role]
                )}
              >
                {entry.label}
              </span>
              <Users
                className={cn('h-4 w-4', entry.role === 'super_admin' ? 'text-gold' : 'text-muted')}
              />
            </div>
            <p
              className={cn(
                'mt-2 text-2xl font-extrabold tracking-tight',
                entry.role === 'super_admin' ? 'text-white' : 'text-ink'
              )}
            >
              {entry.users ?? 0}
            </p>
            <p
              className={cn(
                'mt-0.5 text-[10px]',
                entry.role === 'super_admin' ? 'text-white/45' : 'text-muted'
              )}
            >
              {(entry.permissions ?? []).length} permissions granted
            </p>
          </div>
        ))}
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-end gap-2.5 border-b border-line/70 px-4 py-3.5">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search name or email…"
            className="min-w-[200px] flex-1"
          />
          <Select
            value={role}
            onChange={(event) => setRole(event.target.value)}
            containerClassName="w-40"
          >
            <option value="">All roles</option>
            {Object.entries(roleLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          <Select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            containerClassName="w-36"
          >
            <option value="">Any status</option>
            <option value="active">Active</option>
            <option value="invited">Invited</option>
            <option value="suspended">Suspended</option>
          </Select>
          {filtersActive && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearch('');
                setRole('');
                setStatus('');
              }}
            >
              Reset
            </Button>
          )}
          <span className="ml-auto text-[10.5px] text-muted">
            {meta?.total ?? 0} total · {totalUsers} accounts
          </span>
        </div>

        {usersQuery.isError ? (
          <ErrorState
            error={usersQuery.error}
            onRetry={usersQuery.refetch}
            title="Team could not be loaded"
          />
        ) : usersQuery.isLoading ? (
          <TableSkeleton rows={7} columns={6} />
        ) : users.length === 0 ? (
          <EmptyState
            icon={Users}
            title={filtersActive ? 'No users match these filters' : 'No users yet'}
            description={
              filtersActive
                ? 'Try another search or clear the role and status filters.'
                : 'Invite your first teammate to collaborate in this workspace.'
            }
            action={
              canWrite ? (
                <Button size="sm" icon={UserPlus} onClick={openInvite}>
                  Invite user
                </Button>
              ) : null
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="table-shell">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Timezone</th>
                    <th>Last sign-in</th>
                    <th>Joined</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((entry) => {
                    const isSelf = entry.id === actor?.id;
                    const manageable = canManage(entry);
                    return (
                      <tr key={entry.id}>
                        <td>
                          <div className="flex items-center gap-2.5">
                            <Avatar name={entry.name} color={entry.avatarColor} size="sm" />
                            <div className="min-w-0">
                              <p className="flex items-center gap-1.5 truncate text-[12.5px] font-bold text-ink">
                                {entry.name}
                                {isSelf && (
                                  <span className="rounded-full bg-mist px-1.5 py-0.5 text-[8.5px] font-bold text-muted">
                                    YOU
                                  </span>
                                )}
                              </p>
                              <p className="truncate text-[10.5px] text-muted">{entry.email}</p>
                            </div>
                          </div>
                        </td>
                        <td>
                          <RoleBadge role={entry.role} label={entry.roleLabel} />
                        </td>
                        <td>
                          <StatusBadge status={entry.status} />
                        </td>
                        <td className="text-[11.5px] text-muted">{entry.timezone || 'UTC'}</td>
                        <td>
                          <p className="text-[11.5px] text-ink/75">
                            {entry.lastLoginAt ? smartTime(entry.lastLoginAt) : 'Never'}
                          </p>
                          <p className="text-[9.5px] text-muted">
                            {entry.lastLoginAt
                              ? relativeTime(entry.lastLoginAt)
                              : 'Invited but not activated'}
                          </p>
                        </td>
                        <td className="text-[11.5px] text-muted">
                          {formatDateTime(entry.createdAt)}
                        </td>
                        <td>
                          <div className="flex items-center justify-end gap-0.5">
                            {manageable ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEdit(entry)}
                                  className="cursor-pointer rounded-lg p-1.5 text-muted transition hover:bg-cloud hover:text-ink"
                                  title="Edit user"
                                  aria-label={`Edit ${entry.name}`}
                                >
                                  <UserCog className="h-3.5 w-3.5" />
                                </button>
                                {entry.status === 'invited' && (
                                  <button
                                    type="button"
                                    onClick={() => onResend(entry)}
                                    className="cursor-pointer rounded-lg p-1.5 text-muted transition hover:bg-cloud hover:text-ink"
                                    title="Resend invitation"
                                    aria-label={`Resend invitation to ${entry.name}`}
                                  >
                                    <Mail className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setRevokeTarget(entry)}
                                  className="cursor-pointer rounded-lg p-1.5 text-muted transition hover:bg-cloud hover:text-ink"
                                  title="Revoke all sessions"
                                  aria-label={`Revoke sessions for ${entry.name}`}
                                >
                                  <UserX className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setResetTarget(entry)}
                                  className="cursor-pointer rounded-lg p-1.5 text-muted transition hover:bg-cloud hover:text-ink"
                                  title="Force password reset"
                                  aria-label={`Force password reset for ${entry.name}`}
                                >
                                  <KeyRound className="h-3.5 w-3.5" />
                                </button>
                              </>
                            ) : (
                              <span className="pr-1 text-[9.5px] text-muted">
                                {isSelf ? 'Current account' : 'Read only'}
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination meta={meta} onPageChange={setPage} className="border-t border-line/70" />
          </>
        )}
      </Card>

      <Card>
        <CardHeader
          eyebrow="Access model"
          title="Fixed role matrix"
          description="Roles are intentionally fixed so permissions stay predictable and auditable."
          action={<Badge tone="neutral">{matrix.length} roles</Badge>}
        />
        <div className="grid gap-3 px-5 pb-5 sm:grid-cols-2 xl:grid-cols-4">
          {matrix.map((entry) => (
            <div key={entry.role} className="rounded-2xl border border-line/70 bg-cream/40 p-3.5">
              <div className="flex items-center justify-between">
                <RoleBadge role={entry.role} label={entry.label} />
                <span className="text-[10px] font-bold text-muted">{entry.users ?? 0} users</span>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-muted">
                {roleDescriptions[entry.role]}
              </p>
              <details className="mt-2.5">
                <summary className="cursor-pointer text-[10.5px] font-semibold text-flame-deep select-none">
                  {(entry.permissions ?? []).length} permissions
                </summary>
                <div className="mt-2 flex max-h-36 flex-wrap gap-1 overflow-y-auto">
                  {(entry.permissions ?? []).map((permission) => (
                    <span
                      key={permission}
                      className="rounded-md bg-white px-1.5 py-0.5 font-mono text-[8.5px] text-ink/60 ring-1 ring-line/60"
                    >
                      {permission}
                    </span>
                  ))}
                </div>
              </details>
            </div>
          ))}
        </div>
      </Card>

      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite a teammate"
        description={
          actor?.role === 'super_admin'
            ? 'Invite any role. Invitations expire and can be resent at any time.'
            : 'Administrators can invite Operators and Viewers.'
        }
        size="md"
        footer={
          inviteResult ? (
            <Button
              onClick={() => {
                setInviteOpen(false);
                setInviteResult(null);
              }}
            >
              Done
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => setInviteOpen(false)} disabled={inviting}>
                Cancel
              </Button>
              <Button icon={Mail} loading={inviting} onClick={submitInvite}>
                Send invitation
              </Button>
            </>
          )
        }
      >
        {inviteResult ? (
          <div className="space-y-3">
            <InlineNotice tone="success" icon={Check} title="Account created">
              {inviteResult.user.name} was invited as {roleLabels[inviteResult.user.role]}.
              {inviteResult.emailSent
                ? ' The invitation email is on its way.'
                : ' SMTP is not configured in this environment, so share the link below.'}
            </InlineNotice>
            {inviteResult.inviteUrl && (
              <LinkPanel
                title="Single-use invitation link"
                description="Treat this link like a password. It expires automatically."
                url={inviteResult.inviteUrl}
                onCopy={copyLink}
              />
            )}
            <div className="rounded-xl border border-line/70 bg-cream/40 px-3.5 py-3 text-[11.5px] text-muted">
              <p className="font-semibold text-ink">{inviteResult.user.email}</p>
              <p className="mt-0.5">
                Current status: {titleCase(inviteResult.user.status)} · expires according to the
                invitation policy.
              </p>
            </div>
          </div>
        ) : (
          <form onSubmit={submitInvite} className="space-y-4">
            {inviteError && (
              <InlineNotice tone="danger" title="Unable to invite">
                {inviteError}
              </InlineNotice>
            )}
            <Input
              label="Full name"
              required
              value={inviteForm.name}
              onChange={(event) =>
                setInviteForm((previous) => ({ ...previous, name: event.target.value }))
              }
              placeholder="Priya Raman"
            />
            <Input
              label="Work email"
              type="email"
              required
              value={inviteForm.email}
              onChange={(event) =>
                setInviteForm((previous) => ({ ...previous, email: event.target.value }))
              }
              placeholder="priya@company.com"
            />
            <Select
              label="Role"
              value={inviteForm.role}
              onChange={(event) =>
                setInviteForm((previous) => ({ ...previous, role: event.target.value }))
              }
              hint={roleDescriptions[inviteForm.role]}
            >
              {assignableRoles.map((value) => (
                <option key={value} value={value}>
                  {roleLabels[value]}
                </option>
              ))}
            </Select>
          </form>
        )}
      </Modal>

      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={`Edit ${editTarget?.name ?? 'user'}`}
        description="Role or status changes revoke the user’s active sessions immediately."
        size="md"
        footer={
          <>
            <Button variant="outline" onClick={() => setEditTarget(null)} disabled={updating}>
              Cancel
            </Button>
            <Button loading={updating} onClick={submitEdit}>
              Save changes
            </Button>
          </>
        }
      >
        {editTarget && (
          <form onSubmit={submitEdit} className="space-y-4">
            {editError && (
              <InlineNotice tone="danger" title="Unable to update">
                {editError}
              </InlineNotice>
            )}
            <Input
              label="Full name"
              required
              value={editForm.name}
              onChange={(event) =>
                setEditForm((previous) => ({ ...previous, name: event.target.value }))
              }
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                label="Role"
                value={editForm.role}
                onChange={(event) =>
                  setEditForm((previous) => ({ ...previous, role: event.target.value }))
                }
              >
                {[...new Set([editTarget.role, ...assignableRoles])].map((value) => (
                  <option key={value} value={value}>
                    {roleLabels[value]}
                  </option>
                ))}
              </Select>
              <Select
                label="Status"
                value={editForm.status}
                onChange={(event) =>
                  setEditForm((previous) => ({ ...previous, status: event.target.value }))
                }
                disabled={editTarget.status === 'invited'}
                hint={
                  editTarget.status === 'invited'
                    ? 'Invited users activate by accepting their invitation.'
                    : undefined
                }
              >
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
                {editTarget.status === 'invited' && <option value="invited">Invited</option>}
              </Select>
            </div>
            <Input
              label="Timezone"
              value={editForm.timezone}
              onChange={(event) =>
                setEditForm((previous) => ({ ...previous, timezone: event.target.value }))
              }
              hint="IANA timezone, for example Asia/Kolkata."
            />
            {editForm.role !== editTarget.role && (
              <InlineNotice tone="warning" icon={ShieldCheck} title="Security change">
                Changing the role increments the account’s token version and revokes active
                sessions.
              </InlineNotice>
            )}
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={onRevoke}
        loading={revoking}
        title={`Revoke sessions for ${revokeTarget?.name ?? 'this user'}?`}
        description="Every active refresh session is revoked immediately. The user must sign in again."
        confirmLabel="Revoke sessions"
      >
        <InlineNotice tone="warning" icon={UserX} title="Signed-in devices">
          This includes every browser and device currently holding a refresh session for{' '}
          {revokeTarget?.email}.
        </InlineNotice>
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        onConfirm={onForceReset}
        loading={resetting}
        title={`Force a password reset for ${resetTarget?.name ?? 'this user'}?`}
        description="A single-use reset link is generated. The user’s current password keeps working until the link is used."
        confirmLabel="Generate reset link"
      >
        <InlineNotice tone="warning" icon={KeyRound} title="Administrative action">
          This event is recorded in the audit trail with your account as the actor.
        </InlineNotice>
      </ConfirmDialog>

      <Modal
        open={Boolean(credential)}
        onClose={() => setCredential(null)}
        title={credential?.title ?? 'Single-use link'}
        description="The link is shown once. Share it over a secure channel."
        size="md"
        footer={
          <Button variant="outline" onClick={() => setCredential(null)}>
            Close
          </Button>
        }
      >
        {credential && (
          <LinkPanel
            title="Secure link"
            description={credential.description}
            url={credential.url}
            onCopy={copyLink}
          />
        )}
      </Modal>
    </div>
  );
}
