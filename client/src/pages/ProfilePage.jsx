import { useEffect, useMemo, useState } from 'react';
import { useDispatch } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import {
  BellRing,
  Check,
  Clock3,
  Fingerprint,
  KeyRound,
  Laptop,
  LogOut,
  Mail,
  Palette,
  Save,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UserRound,
  UserX,
} from 'lucide-react';
import { Card, CardHeader } from '../components/ui/Card.jsx';
import { Button } from '../components/ui/Button.jsx';
import { Badge, RoleBadge, StatusBadge } from '../components/ui/Badge.jsx';
import { Input, Select, Toggle } from '../components/ui/Form.jsx';
import { ErrorState, InlineNotice, Skeleton } from '../components/ui/Feedback.jsx';
import { Avatar, DataRow, PageHeader } from '../components/ui/DataDisplay.jsx';
import { ConfirmDialog } from '../components/ui/Modal.jsx';
import {
  useChangePasswordMutation,
  useGetSessionsQuery,
  useLogoutAllSessionsMutation,
  useRevokeSessionMutation,
  useUpdatePreferencesMutation,
  useUpdateProfileMutation,
} from '../store/api/nexusApi.js';
import { useAuth } from '../hooks/useAuth.js';
import { signedOut, userPatched } from '../store/authSlice.js';
import { setAccessToken } from '../lib/api.js';
import {
  cn,
  errorMessage,
  formatDateTime,
  relativeTime,
  roleLabels,
  smartTime,
} from '../lib/utils.js';
import { pushToast } from '../store/uiSlice.js';

const avatarColors = [
  '#FD8549',
  '#FFC123',
  '#DDBD72',
  '#1F8A5B',
  '#4F6B8C',
  '#171717',
  '#D9483B',
  '#8A6FC7',
];

const timezones = [
  'UTC',
  'Africa/Cairo',
  'Africa/Johannesburg',
  'America/Chicago',
  'America/Los_Angeles',
  'America/New_York',
  'America/Sao_Paulo',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
  'Europe/Amsterdam',
  'Europe/Berlin',
  'Europe/London',
  'Europe/Paris',
];

function describeAgent(userAgent = '') {
  const ua = userAgent.toLowerCase();
  const browser = ua.includes('edg/')
    ? 'Edge'
    : ua.includes('firefox')
      ? 'Firefox'
      : ua.includes('chrome')
        ? 'Chrome'
        : ua.includes('safari')
          ? 'Safari'
          : 'Browser';
  const os = ua.includes('iphone')
    ? 'iPhone'
    : ua.includes('ipad')
      ? 'iPad'
      : ua.includes('android')
        ? 'Android'
        : ua.includes('mac os')
          ? 'macOS'
          : ua.includes('windows')
            ? 'Windows'
            : ua.includes('linux')
              ? 'Linux'
              : 'Unknown OS';
  return { browser, os, mobile: /iphone|ipad|android/.test(ua) };
}

function passwordIssues(password) {
  const issues = [];
  if (password.length < 10) issues.push('at least 10 characters');
  if (!/[a-z]/.test(password)) issues.push('a lowercase letter');
  if (!/[A-Z]/.test(password)) issues.push('an uppercase letter');
  if (!/\d/.test(password)) issues.push('a number');
  return issues;
}

export default function ProfilePage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { user } = useAuth();

  const sessionsQuery = useGetSessionsQuery();
  const [updateProfile, { isLoading: savingProfile }] = useUpdateProfileMutation();
  const [updatePreferences, { isLoading: savingPreferences }] = useUpdatePreferencesMutation();
  const [changePassword, { isLoading: changingPassword }] = useChangePasswordMutation();
  const [revokeSession, { isLoading: revokingSession }] = useRevokeSessionMutation();
  const [logoutAll, { isLoading: loggingOutAll }] = useLogoutAllSessionsMutation();

  const [profile, setProfile] = useState({
    name: user?.name ?? '',
    timezone: user?.timezone ?? 'UTC',
    avatarColor: user?.avatarColor ?? '#FD8549',
  });
  const [profileBaseline, setProfileBaseline] = useState(profile);
  const [profileError, setProfileError] = useState('');

  const [preferences, setPreferences] = useState({
    alerts: true,
    deviceStatus: true,
    ruleExecution: false,
    system: true,
    emailAlerts: false,
    emailSeverity: 'critical',
  });
  const [preferencesBaseline, setPreferencesBaseline] = useState(preferences);
  const [preferencesError, setPreferencesError] = useState('');

  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [passwordError, setPasswordError] = useState('');

  const [revokeTarget, setRevokeTarget] = useState(null);
  const [logoutAllOpen, setLogoutAllOpen] = useState(false);

  useEffect(() => {
    if (!user) return;
    const next = {
      name: user.name ?? '',
      timezone: user.timezone ?? 'UTC',
      avatarColor: user.avatarColor ?? '#FD8549',
    };
    setProfile(next);
    setProfileBaseline(next);
    const nextPreferences = {
      alerts: user.preferences?.alerts ?? true,
      deviceStatus: user.preferences?.deviceStatus ?? true,
      ruleExecution: user.preferences?.ruleExecution ?? false,
      system: user.preferences?.system ?? true,
      emailAlerts: user.preferences?.emailAlerts ?? false,
      emailSeverity: user.preferences?.emailSeverity ?? 'critical',
    };
    setPreferences(nextPreferences);
    setPreferencesBaseline(nextPreferences);
  }, [user]);

  const profileDirty = useMemo(
    () => JSON.stringify(profile) !== JSON.stringify(profileBaseline),
    [profile, profileBaseline]
  );
  const preferencesDirty = useMemo(
    () => JSON.stringify(preferences) !== JSON.stringify(preferencesBaseline),
    [preferences, preferencesBaseline]
  );

  const setPreference = (key, value) =>
    setPreferences((previous) => ({ ...previous, [key]: value }));

  const saveProfile = async (event) => {
    event?.preventDefault();
    setProfileError('');
    if (profile.name.trim().length < 2) {
      setProfileError('Your name must be at least two characters.');
      return;
    }
    try {
      const result = await updateProfile({
        name: profile.name.trim(),
        timezone: profile.timezone.trim() || 'UTC',
        avatarColor: profile.avatarColor,
      }).unwrap();
      dispatch(userPatched(result.user));
      const next = {
        name: result.user.name,
        timezone: result.user.timezone,
        avatarColor: result.user.avatarColor,
      };
      setProfile(next);
      setProfileBaseline(next);
      dispatch(pushToast({ title: 'Profile updated', message: 'Your details are up to date.' }));
    } catch (requestError) {
      setProfileError(errorMessage(requestError, 'Your profile could not be saved.'));
    }
  };

  const savePreferences = async (event) => {
    event?.preventDefault();
    setPreferencesError('');
    try {
      const result = await updatePreferences(preferences).unwrap();
      dispatch(userPatched(result.user));
      const next = {
        alerts: result.user.preferences?.alerts ?? true,
        deviceStatus: result.user.preferences?.deviceStatus ?? true,
        ruleExecution: result.user.preferences?.ruleExecution ?? false,
        system: result.user.preferences?.system ?? true,
        emailAlerts: result.user.preferences?.emailAlerts ?? false,
        emailSeverity: result.user.preferences?.emailSeverity ?? 'critical',
      };
      setPreferences(next);
      setPreferencesBaseline(next);
      dispatch(
        pushToast({
          title: 'Preferences saved',
          message: 'New notifications will follow these choices.',
        })
      );
    } catch (requestError) {
      setPreferencesError(errorMessage(requestError, 'Your preferences could not be saved.'));
    }
  };

  const submitPassword = async (event) => {
    event.preventDefault();
    setPasswordError('');
    if (!passwordForm.currentPassword) {
      setPasswordError('Enter your current password.');
      return;
    }
    const issues = passwordIssues(passwordForm.newPassword);
    if (issues.length > 0) {
      setPasswordError(`Your new password needs ${issues.join(', ')}.`);
      return;
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordError('The new password and confirmation do not match.');
      return;
    }
    if (passwordForm.newPassword === passwordForm.currentPassword) {
      setPasswordError('Choose a password different from your current one.');
      return;
    }
    try {
      const result = await changePassword({
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword,
      }).unwrap();
      if (result.accessToken) setAccessToken(result.accessToken);
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      sessionsQuery.refetch();
      dispatch(
        pushToast({
          title: 'Password changed',
          message: 'Your other sessions were signed out for security.',
        })
      );
    } catch (requestError) {
      setPasswordError(errorMessage(requestError, 'Your password could not be changed.'));
    }
  };

  const confirmRevoke = async () => {
    if (!revokeTarget) return;
    try {
      await revokeSession(revokeTarget.id).unwrap();
      const wasCurrent = revokeTarget.current;
      setRevokeTarget(null);
      if (wasCurrent) {
        dispatch(signedOut());
        navigate('/login', { replace: true });
        return;
      }
      dispatch(
        pushToast({
          title: 'Session revoked',
          message: `${describeAgent(revokeTarget.userAgent).browser} on ${describeAgent(revokeTarget.userAgent).os} was signed out.`,
        })
      );
    } catch (requestError) {
      dispatch(
        pushToast({
          title: 'Could not revoke session',
          message: errorMessage(requestError),
          tone: 'danger',
        })
      );
    }
  };

  const confirmLogoutAll = async () => {
    try {
      await logoutAll().unwrap();
      dispatch(signedOut());
      navigate('/login', { replace: true });
    } catch (requestError) {
      dispatch(
        pushToast({
          title: 'Could not sign out all sessions',
          message: errorMessage(requestError),
          tone: 'danger',
        })
      );
    }
  };

  const sessions = sessionsQuery.data?.data ?? [];

  if (!user) {
    return (
      <Card>
        <ErrorState
          title="Profile unavailable"
          error={{ message: 'Sign in again to view your profile.' }}
        />
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Account"
        title="Your profile"
        description="Your identity, personal notification preferences and the sessions that can access this workspace."
      />

      <div className="grid gap-4 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-8">
          <Card>
            <div className="relative overflow-hidden rounded-t-[1.35rem] bg-ink px-5 py-5 sm:px-6">
              <div className="pointer-events-none absolute -top-16 -right-10 h-40 w-40 rounded-full bg-flame/20 blur-3xl" />
              <div className="relative flex flex-wrap items-center gap-4">
                <Avatar
                  name={user.name}
                  color={profile.avatarColor}
                  size="xl"
                  className="ring-4 ring-white/10"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-extrabold tracking-tight text-white">
                      {user.name}
                    </h2>
                    <RoleBadge role={user.role} label={roleLabels[user.role]} />
                  </div>
                  <p className="mt-0.5 text-[12px] text-white/55">{user.email}</p>
                  <p className="mt-1.5 flex flex-wrap items-center gap-2 text-[10.5px] text-white/40">
                    <span className="inline-flex items-center gap-1">
                      <Clock3 className="h-3 w-3" /> {profile.timezone}
                    </span>
                    <span aria-hidden>·</span>
                    <span>Member since {formatDateTime(user.createdAt, 'MMM yyyy')}</span>
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge tone="dark" className="bg-white/10 text-white ring-white/10">
                    {user.permissions?.length ?? 0} permissions
                  </Badge>
                  <StatusBadge
                    status={user.status}
                    className="bg-white/10 text-white ring-white/10"
                  />
                </div>
              </div>
            </div>

            <form onSubmit={saveProfile} className="space-y-4 px-5 py-5 sm:px-6">
              <div className="flex items-center gap-2">
                <UserRound className="h-4 w-4 text-flame" />
                <h3 className="text-[13px] font-bold text-ink">Identity</h3>
                {profileDirty && <Badge tone="gold">Unsaved</Badge>}
              </div>
              {profileError && (
                <InlineNotice tone="danger" title="Unable to save">
                  {profileError}
                </InlineNotice>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Full name"
                  required
                  value={profile.name}
                  onChange={(event) =>
                    setProfile((previous) => ({ ...previous, name: event.target.value }))
                  }
                  maxLength={80}
                />
                <Input
                  label="Email"
                  value={user.email}
                  readOnly
                  disabled
                  hint="Contact an administrator to change your sign-in address."
                />
                <div>
                  <Input
                    label="Timezone"
                    value={profile.timezone}
                    onChange={(event) =>
                      setProfile((previous) => ({ ...previous, timezone: event.target.value }))
                    }
                    list="nexusflow-profile-timezones"
                    hint="Used to localise timestamps in your views."
                  />
                  <datalist id="nexusflow-profile-timezones">
                    {timezones.map((zone) => (
                      <option key={zone} value={zone} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <p className="mb-1.5 text-[11px] font-semibold tracking-[0.12em] text-muted uppercase">
                    <Palette className="mr-1 inline h-3 w-3" /> Avatar colour
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {avatarColors.map((color) => (
                      <button
                        key={color}
                        type="button"
                        onClick={() =>
                          setProfile((previous) => ({ ...previous, avatarColor: color }))
                        }
                        className={cn(
                          'flex h-8 w-8 cursor-pointer items-center justify-center rounded-full ring-2 ring-offset-2 transition',
                          profile.avatarColor === color
                            ? 'ring-ink'
                            : 'ring-transparent hover:ring-line'
                        )}
                        style={{ backgroundColor: color }}
                        aria-label={`Use avatar colour ${color}`}
                        aria-pressed={profile.avatarColor === color}
                      >
                        {profile.avatarColor === color && <Check className="h-4 w-4 text-white" />}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="flex justify-end">
                <Button type="submit" icon={Save} loading={savingProfile} disabled={!profileDirty}>
                  Save profile
                </Button>
              </div>
            </form>
          </Card>

          <Card>
            <CardHeader
              eyebrow="Signal"
              title="Notification preferences"
              description="Choose what reaches you in-app, and which alerts also trigger an email."
              action={preferencesDirty ? <Badge tone="gold">Unsaved</Badge> : null}
            />
            <form onSubmit={savePreferences} className="space-y-3 px-5 pb-5">
              {preferencesError && (
                <InlineNotice tone="danger" title="Unable to save preferences">
                  {preferencesError}
                </InlineNotice>
              )}
              <Toggle
                label="New alerts"
                description="Critical and warning alerts raised by your rules appear in the notification bell."
                checked={preferences.alerts}
                onChange={(value) => setPreference('alerts', value)}
              />
              <Toggle
                label="Device status changes"
                description="When a device goes offline, recovers or reports a failing battery."
                checked={preferences.deviceStatus}
                onChange={(value) => setPreference('deviceStatus', value)}
              />
              <Toggle
                label="Rule execution summaries"
                description="A quiet record of suppressed and triggered evaluations. Useful when tuning thresholds."
                checked={preferences.ruleExecution}
                onChange={(value) => setPreference('ruleExecution', value)}
              />
              <Toggle
                label="System announcements"
                description="Maintenance notices, simulator state changes and security events."
                checked={preferences.system}
                onChange={(value) => setPreference('system', value)}
              />
              <Toggle
                label="Email me critical alerts"
                description="Requires SMTP to be configured. In this environment, emails are written to the server log if SMTP is absent."
                checked={preferences.emailAlerts}
                onChange={(value) => setPreference('emailAlerts', value)}
              />
              {preferences.emailAlerts && (
                <Select
                  label="Email threshold"
                  value={preferences.emailSeverity}
                  onChange={(event) => setPreference('emailSeverity', event.target.value)}
                  containerClassName="sm:w-64"
                  hint="Warning adds more volume; critical keeps email to the urgent signals."
                >
                  <option value="critical">Critical only</option>
                  <option value="warning">Warning and critical</option>
                </Select>
              )}
              <div className="flex justify-end pt-1">
                <Button
                  type="submit"
                  icon={BellRing}
                  loading={savingPreferences}
                  disabled={!preferencesDirty}
                >
                  Save preferences
                </Button>
              </div>
            </form>
          </Card>

          <Card>
            <CardHeader
              eyebrow="Security"
              title="Change password"
              description="Changing your password signs out every other session. Your current session stays active."
            />
            <form onSubmit={submitPassword} className="space-y-4 px-5 pb-5">
              {passwordError && (
                <InlineNotice tone="danger" title="Unable to change password">
                  {passwordError}
                </InlineNotice>
              )}
              <Input
                label="Current password"
                type="password"
                autoComplete="current-password"
                required
                value={passwordForm.currentPassword}
                onChange={(event) =>
                  setPasswordForm((previous) => ({
                    ...previous,
                    currentPassword: event.target.value,
                  }))
                }
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="New password"
                  type="password"
                  autoComplete="new-password"
                  required
                  value={passwordForm.newPassword}
                  onChange={(event) =>
                    setPasswordForm((previous) => ({
                      ...previous,
                      newPassword: event.target.value,
                    }))
                  }
                  hint="At least 10 characters with upper, lower and numeric characters."
                />
                <Input
                  label="Confirm new password"
                  type="password"
                  autoComplete="new-password"
                  required
                  value={passwordForm.confirmPassword}
                  onChange={(event) =>
                    setPasswordForm((previous) => ({
                      ...previous,
                      confirmPassword: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-[10.5px] text-muted">
                  <ShieldCheck className="h-3.5 w-3.5 text-success" /> Passwords are hashed with
                  bcrypt before storage.
                </p>
                <Button
                  type="submit"
                  variant="outline"
                  icon={KeyRound}
                  loading={changingPassword}
                  disabled={
                    !passwordForm.currentPassword ||
                    !passwordForm.newPassword ||
                    !passwordForm.confirmPassword
                  }
                >
                  Update password
                </Button>
              </div>
            </form>
          </Card>
        </div>

        <div className="space-y-4 xl:col-span-4">
          <Card>
            <CardHeader eyebrow="Identity" title="Account summary" />
            <div className="divide-y divide-line/60 px-5 pb-2">
              <DataRow label="Name" value={user.name} />
              <DataRow label="Email" value={user.email} />
              <DataRow label="Role" value={roleLabels[user.role] ?? user.role} />
              <DataRow label="Status" value={<StatusBadge status={user.status} />} />
              <DataRow label="Timezone" value={user.timezone || 'UTC'} />
              <DataRow
                label="Last sign-in"
                value={user.lastLoginAt ? smartTime(user.lastLoginAt) : '—'}
              />
              <DataRow label="Joined" value={formatDateTime(user.createdAt)} />
            </div>
          </Card>

          <Card>
            <CardHeader
              eyebrow="Sessions"
              title="Where you're signed in"
              description="Refresh sessions are rotated on every token renewal."
              action={
                sessionsQuery.isFetching && !sessionsQuery.isLoading ? (
                  <span className="text-[10px] text-muted">Refreshing…</span>
                ) : null
              }
            />
            <div className="px-5 pb-5">
              {sessionsQuery.isError ? (
                <ErrorState
                  error={sessionsQuery.error}
                  onRetry={sessionsQuery.refetch}
                  title="Sessions unavailable"
                />
              ) : sessionsQuery.isLoading ? (
                <div className="space-y-2">
                  <Skeleton className="h-14" />
                  <Skeleton className="h-14" />
                </div>
              ) : sessions.length === 0 ? (
                <p className="py-4 text-center text-[11.5px] text-muted">
                  No active sessions found.
                </p>
              ) : (
                <ul className="space-y-2">
                  {sessions.map((session) => {
                    const agent = describeAgent(session.userAgent);
                    const DeviceIcon = agent.mobile ? Smartphone : Laptop;
                    return (
                      <li
                        key={session.id}
                        className={cn(
                          'rounded-xl border px-3 py-2.5',
                          session.current
                            ? 'border-flame/30 bg-flame/[0.05]'
                            : 'border-line/70 bg-cream/30'
                        )}
                      >
                        <div className="flex items-start gap-2.5">
                          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white text-muted ring-1 ring-line/60">
                            <DeviceIcon className="h-3.5 w-3.5" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <p className="truncate text-[11.5px] font-semibold text-ink">
                                {agent.browser} on {agent.os}
                              </p>
                              {session.current && <Badge tone="flame">Current</Badge>}
                            </div>
                            <p className="mt-0.5 font-mono text-[9.5px] text-muted">
                              {session.ip || 'unknown IP'}
                            </p>
                            <p className="mt-0.5 text-[9.5px] text-muted">
                              Started {relativeTime(session.createdAt)} · expires{' '}
                              {formatDateTime(session.expiresAt, 'd MMM')}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setRevokeTarget(session)}
                            className="cursor-pointer rounded-lg p-1.5 text-muted transition hover:bg-white hover:text-danger"
                            title="Revoke this session"
                            aria-label={`Revoke ${agent.browser} on ${agent.os}`}
                          >
                            <UserX className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              <Button
                variant="outline"
                size="sm"
                icon={LogOut}
                className="mt-3 w-full justify-center"
                onClick={() => setLogoutAllOpen(true)}
              >
                Sign out everywhere
              </Button>
            </div>
          </Card>

          <div className="rounded-2xl border border-line/70 bg-ink px-5 py-4 text-white shadow-card">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-gold" />
              <p className="text-[11.5px] font-bold">Your role, your reach</p>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-white/55">
              {roleLabels[user.role]} accounts carry {user.permissions?.length ?? 0} permissions.
              Permissions are enforced on every API route — hiding a button is never the only guard.
            </p>
            <div className="mt-3 flex flex-wrap gap-1">
              {(user.permissions ?? []).slice(0, 8).map((permission) => (
                <span
                  key={permission}
                  className="rounded-md bg-white/10 px-1.5 py-0.5 font-mono text-[8.5px] text-white/60"
                >
                  {permission}
                </span>
              ))}
              {(user.permissions?.length ?? 0) > 8 && (
                <span className="rounded-md bg-white/10 px-1.5 py-0.5 font-mono text-[8.5px] text-white/60">
                  +{(user.permissions?.length ?? 0) - 8} more
                </span>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-line/70 bg-white p-4 shadow-card">
            <div className="flex items-center gap-2 text-[11px] font-bold text-ink">
              <Fingerprint className="h-3.5 w-3.5 text-flame" /> Session hygiene
            </div>
            <ul className="mt-1.5 space-y-1 text-[10.5px] leading-relaxed text-muted">
              <li className="flex gap-1.5">
                <Check className="mt-0.5 h-3 w-3 shrink-0 text-success" /> Access tokens live in
                memory, never localStorage.
              </li>
              <li className="flex gap-1.5">
                <Check className="mt-0.5 h-3 w-3 shrink-0 text-success" /> Refresh cookies are
                HTTP-only and rotated.
              </li>
              <li className="flex gap-1.5">
                <Check className="mt-0.5 h-3 w-3 shrink-0 text-success" /> Revoking a session takes
                effect on the next refresh.
              </li>
            </ul>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={confirmRevoke}
        loading={revokingSession}
        title={`Sign out ${revokeTarget ? `${describeAgent(revokeTarget.userAgent).browser} on ${describeAgent(revokeTarget.userAgent).os}` : 'this session'}?`}
        description={
          revokeTarget?.current
            ? 'This is your current session. Revoking it signs you out of this browser immediately.'
            : 'The refresh token for this session stops working immediately. Any access token expires shortly.'
        }
        confirmLabel="Revoke session"
      >
        {revokeTarget && (
          <div className="rounded-xl border border-line/70 bg-cream/40 px-3.5 py-3 text-[11.5px] text-muted">
            <p className="font-mono text-[10px] text-ink/70">{revokeTarget.ip || 'unknown IP'}</p>
            <p className="mt-1">Started {formatDateTime(revokeTarget.createdAt)}</p>
          </div>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={logoutAllOpen}
        onClose={() => setLogoutAllOpen(false)}
        onConfirm={confirmLogoutAll}
        loading={loggingOutAll}
        title="Sign out of every session?"
        description="This revokes every refresh session, including this one, and returns you to the sign-in screen."
        confirmLabel="Sign out everywhere"
      >
        <InlineNotice tone="warning" icon={Mail} title="You will need to sign in again">
          Any unsaved changes in other tabs will be lost when their tokens expire.
        </InlineNotice>
      </ConfirmDialog>
    </div>
  );
}
