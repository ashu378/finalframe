import { StudioTour } from './studio-tour';
export const metadata = { title: 'Start here · Final Frame' };
export default function TourPage() {
    return (
        <main className="grid min-h-dvh place-items-center bg-[#090b0a]">
            <StudioTour standalone />
        </main>
    );
}
