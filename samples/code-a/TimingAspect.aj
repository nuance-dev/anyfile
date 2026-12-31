package org.example.timing;

/** Measures every public method of the shop, without touching the shop. */
public aspect TimingAspect {

    pointcut shopWork(): execution(public * org.example.shop..*(..));

    Object around(): shopWork() {
        long start = System.nanoTime();
        try {
            return proceed();
        } finally {
            long ms = (System.nanoTime() - start) / 1_000_000;
            if (ms > 50) {
                System.out.printf("%s took %d ms%n",
                    thisJoinPointStaticPart.getSignature().toShortString(), ms);
            }
        }
    }

    declare warning: call(void Thread.sleep(long)) && within(org.example.shop..*):
        "Please do not sleep in the shop.";
}
