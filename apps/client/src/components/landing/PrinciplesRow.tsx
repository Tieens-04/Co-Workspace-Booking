import { DrawRule } from '@/components/editorial/DrawRule';
import { SplitReveal } from '@/components/editorial/SplitReveal';
import { ScrollReveal } from '@/components/motion/ScrollReveal';

/** Booking rules the server enforces, stated plainly (see AGENTS.md "Booking time rules"). */
const PRINCIPLES = [
  {
    title: 'Khung 30 phút',
    body: 'Giờ bắt đầu và kết thúc luôn theo khung 30 phút, dễ khớp với lịch làm việc của bạn.',
  },
  {
    title: 'Từ 1 đến 8 giờ',
    body: 'Mỗi lượt đặt kéo dài từ 1 đến 8 giờ và cần đặt trước giờ bắt đầu ít nhất 30 phút.',
  },
  {
    title: 'Thanh toán tại quầy',
    body: 'Trả bằng tiền mặt hoặc mã QR do nhân viên đưa. Bạn tự hủy được khi còn ít nhất 1 giờ trước giờ bắt đầu.',
  },
] as const;

/** Bento row of 01 / 02 / 03 booking principles. */
export function PrinciplesRow() {
  return (
    <section aria-labelledby="landing-principles-title" className="pb-20 md:pb-28">
      <div className="container-page">
        <DrawRule />
        <div className="grid gap-8 pt-8 lg:grid-cols-12 lg:gap-10">
          <header className="lg:col-span-3">
            <p className="eyebrow">Nguyên tắc đặt chỗ</p>
            <SplitReveal
              as="h2"
              id="landing-principles-title"
              by="words"
              duration={0.48}
              className="mt-3 text-h2 font-normal"
            >
              Rõ ràng từ trước khi bạn đến.
            </SplitReveal>
          </header>
          <ol className="grid gap-5 md:grid-cols-3 lg:col-span-9">
            {PRINCIPLES.map((item, index) => (
              <li key={item.title} className="min-w-0">
                <ScrollReveal
                  variant="card"
                  delayMs={index * 60}
                  className="bento-card flex h-full flex-col gap-3 p-6"
                >
                  <span
                    aria-hidden="true"
                    className="w-fit rounded-full border border-border bg-surface-elevated px-2.5 py-0.5 font-mono text-xs font-medium text-muted-foreground tabular-nums"
                  >
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <h3 className="text-h3 font-normal">{item.title}</h3>
                  <p className="text-[0.9375rem] leading-relaxed text-muted-foreground">
                    {item.body}
                  </p>
                </ScrollReveal>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
