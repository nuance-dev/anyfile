namespace Quantum.CoinToss {
    open Microsoft.Quantum.Canon;
    open Microsoft.Quantum.Intrinsic;
    open Microsoft.Quantum.Measurement;

    /// # Summary
    /// A fair coin: one qubit, half zero and half one, then measured.
    operation Toss() : Result {
        use q = Qubit();
        H(q);
        return MResetZ(q);
    }

    @EntryPoint()
    operation Main() : Int {
        mutable heads = 0;
        for _ in 1..100 {
            if Toss() == One {
                set heads += 1;
            }
        }
        Message($"{heads} heads out of 100");
        return heads;
    }
}
