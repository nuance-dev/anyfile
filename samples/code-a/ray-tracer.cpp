// One red ball in blue light, written to a picture.
#include <algorithm>
#include <cmath>
#include <fstream>
#include <optional>

struct Vec {
    double x{}, y{}, z{};
    friend Vec operator+(Vec a, Vec b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
    friend Vec operator-(Vec a, Vec b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
    friend Vec operator*(Vec a, double k) { return {a.x * k, a.y * k, a.z * k}; }
    friend double dot(Vec a, Vec b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
    Vec unit() const { return *this * (1 / std::sqrt(dot(*this, *this))); }
};

struct Sphere {
    Vec centre;
    double radius;

    std::optional<double> hit(Vec from, Vec direction) const {
        const Vec oc = from - centre;
        const double b = dot(oc, direction), c = dot(oc, oc) - radius * radius;
        const double d = b * b - c;
        if (d < 0) return std::nullopt;
        return -b - std::sqrt(d);
    }
};

int main() {
    constexpr int width = 640, height = 400;
    const Sphere ball{{0, 0, 5}, 1.5};
    const Vec light = Vec{-1, -1.2, -0.8}.unit();

    std::ofstream out("ball.ppm");
    out << "P3\n" << width << ' ' << height << "\n255\n";

    for (int j = 0; j < height; ++j)
        for (int i = 0; i < width; ++i) {
            const Vec ray = Vec{(i - width / 2) / 400.0, (j - height / 2) / 400.0, 1}.unit();
            Vec colour{0.08, 0.10, 0.16 + 0.2 * j / height};
            if (auto t = ball.hit({}, ray)) {
                const Vec normal = (ray * *t - ball.centre).unit();
                const double shade = std::max(0.0, dot(normal, light));
                colour = Vec{0.9, 0.25, 0.2} * shade + Vec{0.03, 0.04, 0.10};
            }
            for (double c : {colour.x, colour.y, colour.z})
                out << static_cast<int>(255 * std::sqrt(std::clamp(c, 0.0, 1.0))) << ' ';
        }
}
