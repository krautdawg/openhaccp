import { ExternalLink } from 'lucide-react';
import { BLS_SOURCE, BLS_VERSION } from '../../../../shared/labels/ingredient.ts';
import { useText } from '../../../lang/index.ts';
import { Back } from './common.tsx';

/** Where the nutrient values come from, as the licence CC BY 4.0 asks for it. */
export function Sources() {
  const tx = useText();
  const link = (href: string, name: string) => <a href={href} target="_blank" rel="noreferrer">{name} <ExternalLink size={16} aria-hidden /></a>;
  return (
    <div className="lab-prose">
      <Back to="/etiketten">{tx('haccp.lab.tab.labels')}</Back>
      <h2 className="lab-title">{tx('haccp.lab.sources')}</h2>
      <p>{tx('haccp.lab.src.intro', { version: BLS_VERSION })}</p>
      <dl className="facts lab-facts">
        <dt>{tx('haccp.lab.src.cite')}</dt><dd lang="de">{BLS_SOURCE.attribution}</dd>
        <dt>DOI</dt><dd>{link(BLS_SOURCE.doi, '10.25826/Data20251217-134202-0')}</dd>
        <dt>{tx('haccp.lab.src.license')}</dt><dd>{link(BLS_SOURCE.licenseUrl, BLS_SOURCE.license)}</dd>
        <dt>{tx('haccp.lab.src.download')}</dt><dd>{link(BLS_SOURCE.download, 'blsdb.de')}</dd>
        <dt>{tx('haccp.lab.src.change')}</dt><dd>{tx('haccp.lab.src.changeText')}</dd>
      </dl>
      <h3>{tx('haccp.lab.src.meaning')}</h3>
      <ul>
        <li>{tx('haccp.lab.src.average')}</li>
        <li>{tx('haccp.lab.src.missing')}</li>
        <li>{tx('haccp.lab.src.allergens')}</li>
        <li>{tx('haccp.lab.src.energy')}</li>
      </ul>
    </div>
  );
}
