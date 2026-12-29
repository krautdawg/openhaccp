import { useQuery } from '@tanstack/react-query';
import { Navigate, Route, Routes } from 'react-router';
import { BRAND } from '../shared/brand.ts';
import { Shell } from './components/Shell.tsx';
import { api } from './lib/api.ts';
import { useInstanceConfig, useMe } from './lib/session.tsx';
import './lib/search.ts';
import { AcceptInvite } from './pages/AcceptInvite.tsx';
import { Communication } from './pages/Communication.tsx';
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
import { AllergensPage } from './pages/haccp/allergens/index.tsx';
import { LabelsPage } from './pages/haccp/labels/index.tsx';
import { TodayPage } from './pages/haccp/capture/index.tsx';
import { ConceptPage } from './pages/haccp/concept/index.tsx';
import { DeviationsPage } from './pages/haccp/deviations/index.tsx';
import { ExportPage } from './pages/haccp/export/index.tsx';
import { InspectPage } from './pages/haccp/inspect/index.tsx';
import { OnboardingPage } from './pages/haccp/onboarding/index.tsx';
import { PlanPage } from './pages/haccp/plan/index.tsx';
import { RecordPage } from './pages/haccp/record/index.tsx';
import { SuppliersPage } from './pages/haccp/suppliers/index.tsx';
import { TeamPage } from './pages/haccp/team/index.tsx';
import { NotifySettingsPage, NotifyUnsubscribePage } from './pages/haccp/notify/index.tsx';
import { SensorsPage } from './pages/haccp/sensors/index.tsx';
import { StationsSettingsPage } from './pages/haccp/stations/index.tsx';
import { UiLangProvider } from './lang/index.ts';
import { Agents } from './pages/settings/Agents.tsx';
import { Connect } from './pages/agents/Connect.tsx';
import { webExtension } from './extensions.ts';

export function App() {
  const me = useMe();
  const cfg = useInstanceConfig();
  // Interface language (decision D15): the account's choice, else the server's answer for this visitor.
  return (
    <UiLangProvider initial={me.data?.uiLanguage ?? cfg.data?.language}>
    <Routes>
      {/* Inspector link: public, works signed in or out, never inside the shell. */}
      <Route path="/pruefung/:token" element={<InspectPage />} />
      {/* Unsubscribe link of a notification mail: public, works signed in or out. */}
      <Route path="/benachrichtigungen/abmelden" element={<NotifyUnsubscribePage />} />
      <Route path="*" element={<AdminApp />} />
    </Routes>
    </UiLangProvider>
  );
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
        <Route path="/" element={<Navigate to="/anmelden" replace />} />
        <Route path="/anmelden" element={<Login />} />
        <Route path="/einladung" element={<AcceptInvite />} />
        <Route path="/passwort-neu" element={<ResetPassword />} />
        <Route path="/abmelden" element={<Unsubscribe />} />
        <Route path="/verbinden" element={<Connect me={null} />} />
        <Route path="*" element={<Navigate to="/anmelden" replace />} />
      </Routes>
    );
  }
  const user = me.data;
  return (
    <Routes>
      <Route element={<Shell me={me.data} demo={!!cfg.data?.demo || me.data.organization.isDemo} />}>
        {/* Heute replaces the overview at /; the chassis overview stays reachable at /uebersicht. */}
        <Route index element={<TodayPage me={me.data} />} />
        <Route path="/uebersicht" element={<Overview me={me.data} />} />
        <Route path="/protokoll/:id?" element={<RecordPage me={me.data} />} />
        <Route path="/abweichungen/:id?" element={<DeviationsPage me={me.data} />} />
        <Route path="/plan/*" element={<PlanPage me={me.data} />} />
        <Route path="/team/:id?" element={<TeamPage me={me.data} />} />
        <Route path="/lieferanten/:id?" element={<SuppliersPage me={me.data} />} />
        <Route path="/allergene/:id?" element={<AllergensPage me={me.data} />} />
        <Route path="/etiketten/*" element={<LabelsPage me={me.data} />} />
        <Route path="/haccp-konzept/*" element={<ConceptPage me={me.data} />} />
        <Route path="/export" element={<ExportPage me={me.data} />} />
        <Route path="/sensoren/:id?" element={<SensorsPage me={me.data} />} />
        <Route path="/einrichtung" element={<OnboardingPage me={me.data} />} />
        <Route path="/verbinden" element={<Connect me={me.data} />} />
        <Route path="/aufgaben" element={<Tasks me={me.data} />} />
        {/* One route per list page: opening or closing a sheet must not remount the list (search text, selection). */}
        <Route path="/personen/:id?" element={<Persons me={me.data} />} />
        <Route path="/kommunikation/:id?" element={<Communication me={me.data} />} />
        <Route path="/dokumente/:id?" element={<Documents me={me.data} />} />
        {/* A fork's pages (extensions.ts); none upstream. */}
        {webExtension.routes.map((r) => <Route key={r.path} path={r.path} element={<r.component me={user} />} />)}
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
          <Route path="benachrichtigungen" element={<NotifySettingsPage me={me.data} />} />
          <Route path="stationen" element={<StationsSettingsPage me={me.data} />} />
          <Route path="zugaenge" element={<Users me={me.data} />} />
          <Route path="rollen" element={<Roles me={me.data} />} />
          <Route path="api" element={<ApiTokens me={me.data} />} />
          <Route path="agenten" element={<Agents me={me.data} />} />
          <Route path="protokoll" element={<AuditLog />} />
        </Route>
        {/* Right after signing in the app is still on /anmelden: go on to Heute. */}
        <Route path="/anmelden" element={<Navigate to="/" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
