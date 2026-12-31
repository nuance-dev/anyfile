namespace Utils;

/**
 * Text filters, compiled to an extension
 */
class Filter
{
    const VERSION = "1.0";

    protected allowed = "";

    public function __construct(string! allowed = "") -> void
    {
        let this->allowed = allowed;
    }

    /** Keeps letters only */
    public function alpha(string text) -> string
    {
        char ch;
        string filtered = "";

        for ch in text {
            if (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') {
                let filtered .= ch;
            }
        }
        return filtered;
    }

    public static function isEven(int n) -> boolean
    {
        return n % 2 == 0;
    }
}
