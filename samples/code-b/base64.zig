const std = @import("std");

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/// Encodes `input`. The caller owns the result.
pub fn encode(allocator: std.mem.Allocator, input: []const u8) ![]u8 {
    const out = try allocator.alloc(u8, (input.len + 2) / 3 * 4);
    errdefer allocator.free(out);

    var i: usize = 0;
    var o: usize = 0;
    while (i < input.len) : ({
        i += 3;
        o += 4;
    }) {
        const left = @min(3, input.len - i);
        var group: u24 = 0;
        for (0..3) |k| group = group << 8 | @as(u24, if (k < left) input[i + k] else 0);

        for (0..4) |k| {
            const shift: u5 = @intCast(18 - 6 * k);
            out[o + k] = if (k <= left) alphabet[group >> shift & 63] else '=';
        }
    }
    return out;
}

test "the classic examples" {
    const cases = .{ .{ "", "" }, .{ "f", "Zg==" }, .{ "fo", "Zm8=" }, .{ "foobar", "Zm9vYmFy" } };
    inline for (cases) |case| {
        const got = try encode(std.testing.allocator, case[0]);
        defer std.testing.allocator.free(got);
        try std.testing.expectEqualStrings(case[1], got);
    }
}
