#include <oxstd.oxh>

// Ordinary least squares on made-up data
main()
{
    decl n = 200, beta = <1; 0.5; -2>;
    decl x = ones(n, 1) ~ rann(n, 2);
    decl y = x * beta + 0.3 * rann(n, 1);

    decl b, s2, res;
    olsc(y, x, &b);
    res = y - x * b;
    s2 = sumsqrc(res) / (n - columns(x));

    decl se = sqrt(diagonal(s2 * invertsym(x'x)))';
    println("%c", {"estimate", "std. error", "t"}, "%12.4f", b ~ se ~ b ./ se);
}
