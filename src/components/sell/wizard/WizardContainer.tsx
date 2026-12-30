'use client';

import StepCheckout from './StepCheckout';
import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuthStore } from '@/store/useAuthStore';

export type WizardStep = 'plan' | 'account' | 'supplier' | 'payment';

export default function WizardContainer() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const user = useAuthStore((state) => state.user);
  const [checkoutInProgress, setCheckoutInProgress] = useState(false);
  const selectedPlan = searchParams.get('plan') || '1';
  const referralCode = searchParams.get('referral_code') || '';
  const accessCode = searchParams.get('code') || '';
  const directoryCheckout = searchParams.get('checkout') === 'directory';

  useEffect(() => {
    if (!user || checkoutInProgress) return;
    const preservedParams = new URLSearchParams(searchParams.toString());
    preservedParams.set('plan', selectedPlan);
    const role = user.role?.toLowerCase();
    const target = role === 'supplier' || role === 'admin'
      ? '/admin/my-subscription'
      : '/client/become-supplier';
    router.replace(`${target}?${preservedParams.toString()}`);
  }, [router, searchParams, selectedPlan, checkoutInProgress, user]);

  if (user && !checkoutInProgress) {
    return (
      <div className="flex min-h-40 items-center justify-center text-sm font-medium text-gray-500">
        Abriendo tu panel…
      </div>
    );
  }

  return (
    <div className="rounded-xl bg-white p-4 shadow-sm md:p-6">
      <StepCheckout
        selectedPlan={selectedPlan}
        referralCode={referralCode}
        accessCode={accessCode}
        directoryCheckout={directoryCheckout}
        onCheckoutStart={() => setCheckoutInProgress(true)}
      />
    </div>
  );
}
