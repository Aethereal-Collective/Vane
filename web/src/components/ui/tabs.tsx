import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { motion } from "motion/react";
import { SPRING_SWAP } from "@/lib/ease";
import { cn } from "../../lib/utils";

const TabsContext = React.createContext<{
  value?: string;
  layoutId: string;
}>({ layoutId: "tabs" });

const Tabs = React.forwardRef<
  React.ComponentRef<typeof TabsPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Root>
>(({ value, defaultValue, onValueChange, ...props }, ref) => {
  const [internal, setInternal] = React.useState(defaultValue ?? "");
  const layoutId = React.useId();
  const current = value !== undefined ? value : internal;

  const handleChange = React.useCallback(
    (next: string) => {
      if (value === undefined) setInternal(next);
      onValueChange?.(next);
    },
    [value, onValueChange]
  );

  return (
    <TabsContext.Provider value={{ value: current, layoutId }}>
      <TabsPrimitive.Root
        ref={ref}
        value={current}
        onValueChange={handleChange}
        {...props}
      />
    </TabsContext.Provider>
  );
});
Tabs.displayName = TabsPrimitive.Root.displayName;

const TabsList = React.forwardRef<
  React.ComponentRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.List
    ref={ref}
    className={cn(
      "inline-flex min-h-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] p-0.5 text-[var(--muted)]",
      className
    )}
    {...props}
  />
));
TabsList.displayName = TabsPrimitive.List.displayName;

const TabsTrigger = React.forwardRef<
  React.ComponentRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, children, value, ...props }, ref) => {
  const ctx = React.useContext(TabsContext);
  const isActive = ctx.value !== undefined && ctx.value === value;

  return (
    <TabsPrimitive.Trigger
      ref={ref}
      value={value}
      // No panel uses TabsContent, so the id Radix would point at does not exist.
      aria-controls={undefined}
      className={cn(
        "relative inline-flex items-center justify-center whitespace-nowrap rounded-md px-3 py-1 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 data-[state=active]:font-semibold data-[state=active]:text-[var(--fg)]",
        className
      )}
      {...props}
    >
      {isActive && (
        <motion.span
          layoutId={ctx.layoutId}
          transition={SPRING_SWAP}
          className="absolute inset-0 rounded-md bg-[var(--surface)] shadow-xs"
          aria-hidden="true"
        />
      )}
      <span className="relative z-10 inline-flex items-center gap-1.5">
        {children}
      </span>
    </TabsPrimitive.Trigger>
  );
});
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

const TabsContent = React.forwardRef<
  React.ComponentRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn("mt-3 focus-visible:outline-none", className)}
    {...props}
  />
));
TabsContent.displayName = TabsPrimitive.Content.displayName;

export { Tabs, TabsList, TabsTrigger, TabsContent };
