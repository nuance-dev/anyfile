#pragma once
#include <cstddef>
#include <utility>

namespace small {

/// A vector that keeps its first N items without asking for memory.
template <typename T, std::size_t N = 8>
class Vector {
public:
    Vector() = default;
    Vector(const Vector&) = delete;
    ~Vector() { if (data_ != inline_) delete[] data_; }

    void push_back(T value) {
        if (size_ == capacity_) grow();
        data_[size_++] = std::move(value);
    }

    T& operator[](std::size_t i) { return data_[i]; }
    std::size_t size() const noexcept { return size_; }

private:
    void grow();

    T inline_[N];
    T* data_ = inline_;
    std::size_t size_ = 0, capacity_ = N;
};

}  // namespace small
