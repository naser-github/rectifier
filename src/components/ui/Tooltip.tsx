import {
  Provider,
  Root,
  Trigger,
  Portal,
  Content,
  Arrow,
} from "@radix-ui/react-tooltip";
import { useState, type MouseEvent, type ReactNode } from "react";
import { cn } from "../../lib/cn";

interface TooltipProps {
  readonly children: ReactNode;
  readonly content: string;
  readonly side?: "top" | "bottom" | "left" | "right";
  /** For triggers that do nothing else: touch has no hover, so a tap opens. */
  readonly opensOnClick?: boolean;
}

export function Tooltip({
  children,
  content,
  side = "top",
  opensOnClick = false,
}: TooltipProps): ReactNode {
  const [open, setOpen] = useState(false);

  if (!content) {
    return <>{children}</>;
  }

  return (
    <Root delayDuration={400} open={open} onOpenChange={setOpen}>
      <Trigger
        asChild
        {...(opensOnClick && {
          // Preventing the default stops Radix from closing on the same click.
          onClick: (event: MouseEvent) => {
            event.preventDefault();
            setOpen(true);
          },
        })}
      >
        {children}
      </Trigger>
      <Portal>
        <Content
          side={side}
          sideOffset={4}
          className={cn(
            "z-50 max-w-60 rounded-sm bg-black px-2.5 py-1 text-xs text-white shadow-sm",
            "data-[state=delayed-open]:animate-in",
          )}
        >
          {content}
          <Arrow className="fill-black" width={8} height={4} />
        </Content>
      </Portal>
    </Root>
  );
}

export function TooltipProvider({
  children,
}: {
  readonly children: ReactNode;
}): ReactNode {
  return <Provider>{children}</Provider>;
}
