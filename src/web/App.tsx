import { useQuery } from '@tanstack/react-query';
import { Navigate, Route, Routes } from 'react-router';
import { BRAND } from '../shared/brand.ts';
import { Shell } from './components/Shell.tsx';
import { api } from './lib/api.ts';
import { useInstanceConfig, useMe } from './lib/session.tsx';
import './lib/search.ts';
import { AcceptInvite } from './pages/AcceptInvite.tsx';
import { Communication } from './pages/Communication.tsx';
import { DemoStart } from './pages/DemoStart.tsx';
import { Design } from './pages/Design.tsx';
import { Documents } from './pages/Documents.tsx';
import { Login } from './pages/Login.tsx';
import { Overview } from './pages/Overview.tsx';
import { Persons } from './pages/Persons.tsx';
import { ResetPassword } from './pages/ResetPassword.tsx';
import { Setup } from './pages/Setup.tsx';
import { Tasks } from './pages/Tasks.tsx';
import { Unsubscribe } from './pages/Unsubscribe.tsx';
import { ApiTokens } from './pages/settings/ApiTokens.tsx';
import { AuditLog } from './pages/settings/AuditLog.tsx';
import { CustomFieldSettings } from './pages/settings/CustomFieldSettings.tsx';
import { FullExport } from './pages/settings/FullExport.tsx';
import { MailSettings } from './pages/settings/MailSettings.tsx';
import { OrganizationSettings } from './pages/settings/OrganizationSettings.tsx';
import { PrivacySettings } from './pages/settings/PrivacySettings.tsx';
import { Roles } from './pages/settings/Roles.tsx';
import { SecuritySettings } from './pages/settings/SecuritySettings.tsx';
import { SettingsLayout } from './pages/settings/SettingsLayout.tsx';
import { Users } from './pages/settings/Users.tsx';
import { Webhooks } from './pages/settings/Webhooks.tsx';

export function App() {
  return <AdminApp />;
}

function AdminApp() {
  const setup = useQuery({ queryKey: ['setup'], queryFn: () => api<{ needsSetup: boolean }>('/setup') });
  const me = useMe();
  const cfg = useInstanceConfig();

  if (setup.isPending || me.isPending) return null;
  if (setup.isError || me.isError) {
    return (
      <main className="page" role="alert">
        <h1>{BRAND.name} ist gerade nicht erreichbar.</h1>
        <p className="muted" style={{ margin: 'var(--s-3) 0 var(--s-5)' }}>Der Server antwortet nicht. Versuche es gleich noch einmal.</p>
        <button className="btn btn-primary" onClick={() => { void setup.refetch(); void me.refetch(); }}>Erneut versuchen</button>
      </main>
    );
  }
  if (setup.data?.needsSetup) {
    return (
      <Routes>
        <Route path="*" element={<Setup />} />
      </Routes>
    );
  }
  if (!me.data) {
    return (
      <Routes>
        {/* The public demo greets visitors at / with its way in; anywhere else / goes to the sign-in. Only this
            route waits for /config: sign-in and invitation never depend on it. */}
        <Route path="/" element={cfg.isPending ? null : cfg.data?.demo ? <DemoStart resetHours={cfg.data.demoResetHours} /> : <Navigate to="/anmelden" replace />} />
        <Route path="/anmelden" element={<Login />} />
        <Route path="/einladung" element={<AcceptInvite />} />
        <Route path="/passwort-neu" element={<ResetPassword />} />
        <Route path="/abmelden" element={<Unsubscribe />} />
        <Route path="*" element={<Navigate to="/anmelden" replace />} />
      </Routes>
    );
  }
  return (
    <Routes>
      <Route element={<Shell me={me.data} demo={!!cfg.data?.demo || me.data.organization.isDemo} />}>
        <Route index element={<Overview me={me.data} />} />
        <Route path="/aufgaben" element={<Tasks me={me.data} />} />
        {/* One route per list page: opening or closing a sheet must not remount the list (search text, selection). */}
        <Route path="/personen/:id?" element={<Persons me={me.data} />} />
        <Route path="/kommunikation/:id?" element={<Communication me={me.data} />} />
        <Route path="/dokumente/:id?" element={<Documents me={me.data} />} />
        {/* Kit reference for builders and reviewers: admins only, linked from the settings, not in the navigation. */}
        <Route path="/design" element={<Design me={me.data} />} />
        <Route path="/einstellungen" element={<SettingsLayout me={me.data} />}>
          <Route index element={<OrganizationSettings me={me.data} />} />
          <Route path="email" element={<MailSettings me={me.data} />} />
          <Route path="datenschutz" element={<PrivacySettings me={me.data} />} />
          <Route path="export" element={<FullExport me={me.data} />} />
          <Route path="webhooks" element={<Webhooks me={me.data} />} />
          <Route path="felder" element={<CustomFieldSettings me={me.data} />} />
          <Route path="sicherheit" element={<SecuritySettings me={me.data} />} />
          <Route path="zugaenge" element={<Users me={me.data} />} />
          <Route path="rollen" element={<Roles me={me.data} />} />
          <Route path="api" element={<ApiTokens me={me.data} />} />
          <Route path="protokoll" element={<AuditLog />} />
        </Route>
        {/* Right after signing in the app is still on /anmelden: go on to the overview. */}
        <Route path="/anmelden" element={<Navigate to="/" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
