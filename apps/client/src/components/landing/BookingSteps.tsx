import { DrawRule } from '@/components/editorial/DrawRule';
import { SplitReveal } from '@/components/editorial/SplitReveal';
import { ScrollReveal } from '@/components/motion/ScrollReveal';

/** The real customer flow: room detail -> time grid -> review -> booking code, pay at the counter. */
const STEPS = [
  {
    title: 'Chọn không gian',
    body: 'Lọc theo sức chứa, mức giá và tiện ích để tìm phòng phù hợp với buổi làm việc.',
  },
  {
    title: 'Chọn ngày và khung giờ trống',
    body: 'Chọn giờ theo khung 30 phút trên lịch của phòng. Mỗi lượt từ 1 đến 8 giờ.',
  },
  {
    title: 'Xem lại và xác nhận',
    body: 'Hệ thống tính giá theo số giờ và giá phòng. Đăng nhập để xác nhận đặt chỗ.',
  },
  {
    title: 'Nhận mã đặt phòng',
    body: 'Bạn nhận mã dạng CS-YYYYMMDD-XXXX. Thanh toán tại quầy; lượt đặt ở trạng thái “Chưa thanh toán” cho đến khi nhân viên xác nhận.',
  },
] as const;

/** Four-step Bento process strip. */
export function BookingSteps() {
  return (
    <section aria-labelledby="landing-steps-title" className="py-16 md:py-24">
      <div className="container-page grid gap-10 md:gap-12">
        <DrawRule />
        <header className="grid gap-4 lg:grid-cols-12 lg:gap-10">
          <p className="eyebrow lg:col-span-3 lg:pt-3">Cách đặt chỗ</p>
          <SplitReveal
            as="h2"
            id="landing-steps-title"
            by="words"
            duration={0.48}
            className="text-display-lg font-normal lg:col-span-7"
          >
            Đặt chỗ trong bốn bước.
          </SplitReveal>
        </header>
        <ol className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step, index) => (
            <li key={step.title} className="min-w-0">
              <ScrollReveal
                variant="card"
                delayMs={index * 60}
                className="bento-card flex h-full flex-col gap-4 p-6"
              >
                <span
                  aria-hidden="true"
                  className="w-fit rounded-full border border-border bg-surface-elevated px-3 py-1 font-mono text-xs font-medium text-foreground tabular-nums"
                >
                  {String(index + 1).padStart(2, '0')}
                </span>
                <div className="grid gap-2">
                  <h3 className="text-h3 font-normal">{step.title}</h3>
                  <p className="text-[0.9375rem] leading-relaxed text-muted-foreground">
                    {step.body}
                  </p>
                </div>
              </ScrollReveal>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
