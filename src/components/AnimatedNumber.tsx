import { useEffect, useRef, useState } from 'react';
import { animate } from 'motion/react';

interface AnimatedNumberProps {
  value: number;
  decimals?: number;
  suffix?: string;
}

export function AnimatedNumber({ value, decimals = 0, suffix = '' }: AnimatedNumberProps) {
  const [display, setDisplay] = useState<number>(value);
  const prevRef = useRef<number>(value);

  useEffect(() => {
    const start = prevRef.current;
    const end = value;
    if (Math.abs(start - end) < 0.001) {
      setDisplay(end);
      return;
    }

    const controls = animate(start, end, {
      duration: 0.45,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (latest) => {
        setDisplay(latest);
      },
      onComplete: () => {
        prevRef.current = end;
        setDisplay(end);
      },
    });

    return () => {
      controls.stop();
      prevRef.current = end;
    };
  }, [value]);

  const formatted = decimals > 0 ? display.toFixed(decimals) : Math.round(display).toString();
  return (
    <>
      {formatted}
      {suffix}
    </>
  );
}
