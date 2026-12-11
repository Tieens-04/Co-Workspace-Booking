import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScrollReveal } from '@/components/motion/ScrollReveal';
import { usePageTitle } from '../hooks/usePageTitle';

export const NotFoundPage: React.FC = () => {
  usePageTitle('Không tìm thấy trang');
  return (
    <section className="container-page flex flex-1 items-center py-16 md:py-24">
      <ScrollReveal
        variant="hero"
        immediate
        className="glass-panel relative grid w-full gap-8 overflow-hidden rounded-[28px] p-8 md:grid-cols-[auto_minmax(0,1fr)] md:items-end md:gap-14 md:rounded-[36px] md:p-14"
      >
        <div className="footer-horizon-glow" aria-hidden="true" />
        <h1 className="relative z-10 font-mono text-[clamp(5.5rem,3rem+11vw,12rem)] leading-[0.88] font-normal tracking-[-0.04em] text-foreground tabular-nums">
          404
        </h1>
        <div className="relative z-10 grid max-w-[46ch] gap-4 border-t border-border pt-6 md:mb-3 md:border-t-0 md:border-l md:pt-0 md:pl-10">
          <p className="eyebrow">Lỗi đường dẫn</p>
          <h2 className="text-h2 font-normal">Không tìm thấy trang</h2>
          <p className="text-muted-foreground">
            Đường dẫn bạn yêu cầu không tồn tại trên hệ thống hoặc đã được di chuyển. Bạn có thể
            quay về trang chủ hoặc xem danh sách phòng.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Button asChild variant="glass">
              <Link to="/">
                <ArrowLeft aria-hidden="true" />
                Về trang chủ
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/rooms">
                Khám phá phòng
                <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
      </ScrollReveal>
    </section>
  );
};
