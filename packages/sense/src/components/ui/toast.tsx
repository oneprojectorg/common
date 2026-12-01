'use client';

import { Toast as ToastPrimitive } from '@base-ui/react/toast';
import * as React from 'react';
import {
  LuCircleCheck,
  LuInfo,
  LuLoaderCircle,
  LuOctagonX,
  LuTriangleAlert,
  LuX,
} from 'react-icons/lu';

import { cn } from '../../lib/utils';
import { Button } from './button';

// Base UI's toast manager, created outside React so the `toast.*` facade below
// can fire from anywhere (a global, framework-agnostic entry point).
const manager = ToastPrimitive.createToastManager();

type ToastOptions = {
  description?: React.ReactNode;
  /** ms before auto-dismiss; 0 keeps it until closed. */
  duration?: number;
  id?: string;
  /** Accepted for call-site compat; base-ui has no per-toast flag, so no-op. */
  dismissible?: boolean;
  action?: { label: React.ReactNode; onClick: () => void };
};

const emit =
  (type: string | undefined) =>
  (message: React.ReactNode, opts?: ToastOptions) =>
    manager.add({
      title: message,
      description: opts?.description,
      type,
      timeout: opts?.duration,
      id: opts?.id,
      actionProps: opts?.action
        ? { children: opts.action.label, onClick: opts.action.onClick }
        : undefined,
    });

// Facade exposing the app's `toast.error(msg, { description })` API (and
// friends) on top of the base-ui manager.
const toast = Object.assign(emit(undefined), {
  message: emit(undefined),
  success: emit('success'),
  error: emit('error'),
  info: emit('info'),
  warning: emit('warning'),
  loading: emit('loading'),
  add: manager.add,
  close: (id?: string) => manager.close(id),
  dismiss: (id?: string) => manager.close(id),
  update: manager.update,
  promise: manager.promise,
});

function ToastViewport({ className, ...props }: ToastPrimitive.Viewport.Props) {
  return (
    <ToastPrimitive.Viewport
      data-slot="toast-viewport"
      className={cn(
        // Above the z-50 dialog/sheet layer. The Toaster mounts once at the app
        // root, so its portal sits earlier in the DOM than a dialog's — at equal
        // z-index the dialog wins and a toast raised from inside one (e.g. "link
        // copied" in the share modal) renders behind the scrim.
        'pointer-events-none fixed inset-x-4 bottom-4 z-60 mx-auto w-auto outline-none sm:right-6 sm:bottom-6 sm:left-auto sm:mx-0 sm:w-89',
        className,
      )}
      {...props}
    />
  );
}

function ToastRoot({ className, ...props }: ToastPrimitive.Root.Props) {
  return (
    <ToastPrimitive.Root
      data-slot="toast"
      className={cn(
        'group/toast pointer-events-auto absolute right-0 bottom-0 z-[calc(1000-var(--toast-index))] w-full rounded-lg border bg-popover wrap-anywhere text-popover-foreground shadow-lg will-change-transform outline-none select-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50',
        // Reduced motion zeroes --motion: every transform snaps, toasts only fade.
        '[--motion:1] motion-reduce:[--motion:0]',
        '[--behind:min(var(--toast-index),1)] [--gap:0.875rem] [--height:var(--toast-frontmost-height,var(--toast-height))] [--lift:calc(var(--toast-index)*var(--gap)*-1)] [--offset-y:calc(var(--toast-offset-y)*-1+var(--lift))] [--scale:calc(1-var(--toast-index)*0.05)]',
        'h-(--height) [transform:translateX(var(--toast-swipe-movement-x))_translateY(calc(var(--lift)+var(--toast-swipe-movement-y)))_scale(var(--scale))] [transition:transform_calc(400ms*var(--motion)),opacity_400ms,height_calc(400ms*var(--motion)),box-shadow_200ms]',
        "after:absolute after:top-full after:left-0 after:h-[calc(var(--gap)+1px)] after:w-full after:content-['']",
        'data-expanded:h-(--toast-height) data-expanded:[transform:translateX(var(--toast-swipe-movement-x))_translateY(calc(var(--offset-y)+var(--toast-swipe-movement-y)))]',
        'data-limited:pointer-events-none data-limited:opacity-0 data-starting-style:[transform:translateY(calc(100%*var(--motion)))] data-starting-style:opacity-0 data-swiping:[transition:none]',
        'data-ending-style:opacity-0 [&[data-ending-style]:not([data-limited]):not([data-swipe-direction])]:[transform:translateY(calc((100%-var(--behind)*60%)*var(--motion)))] [&[data-ending-style]:not([data-limited]):not([data-swipe-direction])]:[transition:transform_calc((400ms+var(--behind)*100ms)*var(--motion)),opacity_calc(400ms-var(--behind)*200ms)]',
        '[&[data-expanded][data-ending-style]:not([data-limited]):not([data-swipe-direction])]:[transform:translateY(calc(var(--offset-y)+100%*var(--motion)))]',
        'data-ending-style:data-swipe-direction:[transition:transform_calc(200ms*var(--motion))_ease-out,opacity_200ms_ease-out]',
        'data-ending-style:data-[swipe-direction=down]:[transform:translateY(calc(var(--toast-swipe-movement-y)+100%))]',
        'data-ending-style:data-[swipe-direction=left]:[transform:translateX(calc(var(--toast-swipe-movement-x)-100%))_translateY(var(--lift))]',
        'data-ending-style:data-[swipe-direction=right]:[transform:translateX(calc(var(--toast-swipe-movement-x)+100%))_translateY(var(--lift))]',
        'data-ending-style:data-[swipe-direction=up]:[transform:translateY(calc(var(--toast-swipe-movement-y)-100%))]',
        'data-expanded:data-ending-style:data-[swipe-direction=down]:[transform:translateY(calc(var(--toast-swipe-movement-y)+100%))]',
        'data-expanded:data-ending-style:data-[swipe-direction=left]:[transform:translateX(calc(var(--toast-swipe-movement-x)-100%))_translateY(var(--offset-y))]',
        'data-expanded:data-ending-style:data-[swipe-direction=right]:[transform:translateX(calc(var(--toast-swipe-movement-x)+100%))_translateY(var(--offset-y))]',
        'data-expanded:data-ending-style:data-[swipe-direction=up]:[transform:translateY(calc(var(--toast-swipe-movement-y)-100%))]',
        className,
      )}
      {...props}
    />
  );
}

function ToastContent({ className, ...props }: ToastPrimitive.Content.Props) {
  return (
    <ToastPrimitive.Content
      data-slot="toast-content"
      className={cn(
        'flex h-full items-center gap-1.5 p-4 transition-opacity duration-400 data-behind:opacity-0 data-behind:not-data-expanded:pointer-events-none data-expanded:opacity-100',
        className,
      )}
      {...props}
    />
  );
}

function ToastTitle({ className, ...props }: ToastPrimitive.Title.Props) {
  return (
    <ToastPrimitive.Title
      data-slot="toast-title"
      className={cn('text-label font-strong', className)}
      {...props}
    />
  );
}

function ToastDescription({
  className,
  ...props
}: ToastPrimitive.Description.Props) {
  return (
    <ToastPrimitive.Description
      data-slot="toast-description"
      className={cn('text-sm leading-snug text-muted-foreground', className)}
      {...props}
    />
  );
}

function ToastAction({
  className,
  render = <Button size="sm" />,
  ...props
}: ToastPrimitive.Action.Props) {
  return (
    <ToastPrimitive.Action
      data-slot="toast-action"
      render={render}
      className={cn('shrink-0', className)}
      {...props}
    />
  );
}

function ToastClose({
  className,
  children,
  render = <Button variant="outline" size="icon-xs" />,
  ...props
}: ToastPrimitive.Close.Props) {
  return (
    <ToastPrimitive.Close
      data-slot="toast-close"
      aria-label="Close toast"
      render={render}
      className={cn(
        "absolute start-0 top-0 z-1 size-5 -translate-x-1/3 -translate-y-1/3 rounded-full bg-popover text-foreground after:absolute after:-inset-1 after:content-[''] rtl:translate-x-1/3",
        className,
      )}
      {...props}
    >
      {children ?? <LuX className="size-3" aria-hidden="true" />}
    </ToastPrimitive.Close>
  );
}

function ToastIcon({ type }: { type: string | undefined }) {
  const icon = (() => {
    switch (type) {
      case 'success':
        return <LuCircleCheck aria-hidden="true" />;
      case 'info':
        return <LuInfo aria-hidden="true" />;
      case 'warning':
        return <LuTriangleAlert aria-hidden="true" />;
      case 'error':
        return <LuOctagonX className="text-destructive" aria-hidden="true" />;
      case 'loading':
        return <LuLoaderCircle className="animate-spin" aria-hidden="true" />;
      default:
        return null;
    }
  })();

  if (!icon) {
    return null;
  }

  return (
    <span
      data-slot="toast-icon"
      className="-ms-0.75 me-1 flex size-4 shrink-0 items-center [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4"
    >
      {icon}
    </span>
  );
}

function ToastList() {
  const { toasts } = ToastPrimitive.useToastManager();

  return toasts.map((toastItem) => (
    <ToastRoot key={toastItem.id} toast={toastItem}>
      <ToastContent>
        <ToastClose />
        <ToastIcon type={toastItem.type} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <ToastTitle />
          <ToastDescription />
        </div>
        {toastItem.actionProps ? <ToastAction /> : null}
      </ToastContent>
    </ToastRoot>
  ));
}

function Toaster({
  children,
  toastManager = manager,
  ...props
}: ToastPrimitive.Provider.Props) {
  return (
    <ToastPrimitive.Provider toastManager={toastManager} {...props}>
      {children}
      <ToastPrimitive.Portal data-slot="toast-portal">
        <ToastViewport>
          <ToastList />
        </ToastViewport>
      </ToastPrimitive.Portal>
    </ToastPrimitive.Provider>
  );
}

export { Toaster, toast };
