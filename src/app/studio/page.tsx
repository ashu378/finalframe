import type { Metadata } from 'next';
import { FilmStudio } from './studio';
export const metadata: Metadata = {
    title: 'Short film studio · Final Frame',
    description:
        'Watch, edit and export ten short films in vertical, square or widescreen with sound.',
};
export default function Page() {
    return <FilmStudio />;
}
