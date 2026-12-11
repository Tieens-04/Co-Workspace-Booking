import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SplitReveal } from '@/components/editorial/SplitReveal';
import { ScrollReveal } from '@/components/motion/ScrollReveal';
import { useAuth } from '../../hooks/useAuth';

/** Liquid Glass closing CTA banner: oversized light headline with iridescent accent CTA. */
export function ClosingCta() {
  const { isAuthenticated } = useAuth();

  return (
    <section aria-labelledby="landing-closing-title" className="py-14 md:py-20">
      <div className="container-page">
        <ScrollReveal
          variant="card"
          className="glass-panel relative overflow-hidden rounded-[28px] p-8 md:rounded-[36px] md:p-14"
        >
          <div className="footer-horizon-glow" aria-hidden="true" />
          <div className="relative z-10 grid gap-8 lg:grid-cols-12 lg:items-center lg:gap-12">
            <SplitReveal
              as="h2"
              id="landing-closing-title"
              by="words"
              duration={0.48}
              className="text-display-xl font-normal lg:col-span-8"
            >
              Ý tưởng lớn bắt đầu từ một khung 30 phút.
            </SplitReveal>
            <div className="flex flex-wrap items-center gap-3 lg:col-span-4 lg:justify-end">
              <Button asChild variant="glass" size="lg">
                <Link to="/rooms">
                  Khám phá không gian
                  <ArrowRight aria-hidden="true" className="size-4" />
                </Link>
              </Button>
              {!isAuthenticated && (
                <Button asChild variant="outline" size="lg">
                  <Link to="/register">Tạo tài khoản</Link>
                </Button>
              )}
            </div>
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}
