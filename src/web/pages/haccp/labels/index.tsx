import { Link, Navigate, Route, Routes, useLocation } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import { PageHead } from '../../../components/PageHead.tsx';
import { useText } from '../../../lang/index.ts';
import { useTitle } from '../../../lib/useTitle.ts';
import { IngredientList, IngredientNew, IngredientPage } from './Ingredients.tsx';
import { LabelList, LabelNew } from './Labels.tsx';
import { LabelPage } from './LabelPage.tsx';
import { RecipeList, RecipeNew, RecipePage } from './Recipes.tsx';
import { Sources } from './Sources.tsx';
import '../team/team.css';
import './labels.css';

/** Etiketten: ingredients, recipes calculated from them, and labels with checks, release and print. */
export function LabelsPage({ me }: { me: Me }) {
  const tx = useText();
  useTitle(tx('haccp.lab.title'));
  const { pathname } = useLocation();
  const canWrite = me.permissions.labels === 'write';
  const part = /^\/etiketten\/(rezepte|zutaten|datenquellen)/.exec(pathname)?.[1] ?? 'etiketten';
  // The label pages live directly under /etiketten, so a NavLink could not tell its tab from the others.
  const tab = (to: string, own: string, key: 'haccp.lab.tab.labels' | 'haccp.lab.tab.recipes' | 'haccp.lab.tab.ingredients' | 'haccp.lab.sources') => <Link to={to} aria-current={part === own ? 'page' : undefined}>{tx(key)}</Link>;
  return (
    <div className="page lab">
      <PageHead title={tx('haccp.lab.title')} intro={tx('haccp.lab.intro')} />
      <nav className="subnav" aria-label={tx('haccp.lab.title')}>
        {tab('/etiketten', 'etiketten', 'haccp.lab.tab.labels')}
        {tab('/etiketten/rezepte', 'rezepte', 'haccp.lab.tab.recipes')}
        {tab('/etiketten/zutaten', 'zutaten', 'haccp.lab.tab.ingredients')}
        {tab('/etiketten/datenquellen', 'datenquellen', 'haccp.lab.sources')}
      </nav>
      <Routes>
        <Route index element={<LabelList canWrite={canWrite} />} />
        <Route path="neu" element={canWrite ? <LabelNew /> : <Navigate to="/etiketten" replace />} />
        <Route path=":id" element={<LabelPage canWrite={canWrite} />} />
        <Route path="rezepte" element={<RecipeList canWrite={canWrite} />} />
        <Route path="rezepte/neu" element={canWrite ? <RecipeNew me={me} /> : <Navigate to="/etiketten/rezepte" replace />} />
        <Route path="rezepte/:id" element={<RecipePage me={me} canWrite={canWrite} />} />
        <Route path="zutaten" element={<IngredientList canWrite={canWrite} />} />
        <Route path="zutaten/neu" element={canWrite ? <IngredientNew me={me} /> : <Navigate to="/etiketten/zutaten" replace />} />
        <Route path="zutaten/:id" element={<IngredientPage me={me} canWrite={canWrite} />} />
        <Route path="datenquellen" element={<Sources />} />
        <Route path="*" element={<Navigate to="/etiketten" replace />} />
      </Routes>
    </div>
  );
}
