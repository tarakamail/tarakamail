import { createFileRoute, Link } from '@tanstack/react-router';
import { HomeLayout } from 'fumadocs-ui/layouts/home';
import { baseOptions } from '@/lib/layout.shared';

export const Route = createFileRoute('/')({
  component: Home,
});

function Home() {
  return (
    <HomeLayout {...baseOptions()}>
      <div className="flex flex-col flex-1 justify-center px-4 py-8 text-center">
        <p className="text-sm font-medium tracking-[0.2em] uppercase text-fd-muted-foreground mb-4">
          TarakaMail
        </p>
        <h1 className="font-semibold text-4xl tracking-tight sm:text-5xl mb-5">
          Modern mail infrastructure, thoughtfully built.
        </h1>
        <p className="max-w-xl mx-auto text-fd-muted-foreground text-lg mb-8">
          TarakaMail is being prepared for launch. Documentation, setup guides, and
          product details will arrive here soon.
        </p>
        <Link
          to="/docs/$"
          params={{
            _splat: '',
          }}
          className="px-3 py-2 rounded-lg bg-fd-primary text-fd-primary-foreground font-medium text-sm mx-auto"
        >
          View the placeholder docs
        </Link>
      </div>
    </HomeLayout>
  );
}
