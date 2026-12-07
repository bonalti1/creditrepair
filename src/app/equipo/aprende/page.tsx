"use client";

import { Suspense } from "react";
import LearningCenter from "@/components/staff/learn/LearningCenter";

// The team's learning center (docs/LEARNING-CENTER.md): every teammate, under «My day».

export default function AprendePage() {
  return (
    <Suspense fallback={null}>
      <LearningCenter />
    </Suspense>
  );
}
