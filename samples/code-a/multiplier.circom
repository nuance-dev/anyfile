pragma circom 2.1.6;

include "circomlib/circuits/comparators.circom";

// I know two numbers that make this product, and neither is one.
template Factors() {
    signal input a;
    signal input b;
    signal output product;

    component aIsOne = IsEqual();
    aIsOne.in[0] <== a;
    aIsOne.in[1] <== 1;
    aIsOne.out === 0;

    component bIsOne = IsEqual();
    bIsOne.in[0] <== b;
    bIsOne.in[1] <== 1;
    bIsOne.out === 0;

    product <== a * b;
}

component main = Factors();
