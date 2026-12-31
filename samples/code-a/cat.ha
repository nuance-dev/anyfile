use fmt;
use io;
use os;
use strings;

// Prints files, or whatever is typed.
export fn main() void = {
	if (len(os::args) == 1) {
		copy(os::stdin);
		return;
	};

	for (let path .. os::args[1..]) {
		const file = match (os::open(path)) {
		case let f: io::file =>
			yield f;
		case let err: fs::error =>
			fmt::errorfln("{}: {}", path, fs::strerror(err))!;
			continue;
		};
		defer io::close(file)!;
		copy(file);
	};
};

fn copy(in: io::handle) void = {
	match (io::copy(os::stdout, in)) {
	case size => void;
	case let err: io::error =>
		fmt::fatal("Could not copy:", io::strerror(err));
	};
};
