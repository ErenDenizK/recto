import { type RefObject, useLayoutEffect } from "react";

import type { Filling } from "./filling";

/** Tells how tall the bar's form round `inside` is: the open field is to stand over it. */
export function useTall(inside: RefObject<HTMLElement | null>, own: Filling): void {
  useLayoutEffect(() => {
    const form = inside.current?.closest<HTMLElement>("[data-form]");
    if (!form) return;
    const look = () => own.sight.tall(form.offsetHeight);
    look();
    const observer = new ResizeObserver(look);
    observer.observe(form);
    return () => observer.disconnect();
  }, [inside, own]);
}
