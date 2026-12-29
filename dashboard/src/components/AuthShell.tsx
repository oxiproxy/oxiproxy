import type { ReactNode } from 'react';
import { version } from '../../package.json';
import { Card, CardContent, CardDescription, CardFooter, CardHeader } from './ui/card';

interface AuthShellProps {
  title: string;
  description: string;
  children: ReactNode;
  footer: ReactNode;
}

export default function AuthShell({ title, description, children, footer }: AuthShellProps) {
  return (
    <main className="console-theme grid min-h-dvh place-items-center bg-background px-4 py-8 text-foreground">
      <div className="w-full max-w-[420px]">
        <div className="mb-7 flex items-center justify-center gap-3">
          <img src="/favicon.svg" alt="" className="size-11 rounded-xl shadow-sm" />
          <span className="text-2xl font-semibold tracking-tight">OxiProxy</span>
        </div>
        <Card className="shadow-sm">
          <CardHeader className="p-6 sm:p-8 sm:pb-6">
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            <CardDescription>{description}</CardDescription>
          </CardHeader>
          <CardContent className="px-6 sm:px-8">{children}</CardContent>
          <CardFooter className="flex-col gap-2 border-t px-6 py-5 text-center">{footer}</CardFooter>
        </Card>
        <p className="mt-6 text-center text-xs text-muted-foreground">OxiProxy 控制台 · v{version}</p>
      </div>
    </main>
  );
}
