import AppNav from "@/components/AppNav";
import BillingSync from "@/components/BillingSync";
import OnboardingSync from "@/components/OnboardingSync";
import RequestLocaleProvider from "@/lib/i18n/RequestLocaleProvider";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequestLocaleProvider>
      <div className="client-scale min-h-dvh pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-8">
        <AppNav />
        <OnboardingSync />
        <BillingSync />
        <div className="mx-auto max-w-2xl px-4 pt-5 sm:px-6 sm:pt-8">{children}</div>
      </div>
    </RequestLocaleProvider>
  );
}
