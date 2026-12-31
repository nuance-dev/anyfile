#include <core.p4>
#include <v1model.p4>

header ipv4_t {
    bit<4>  version;    bit<4>  ihl;
    bit<8>  diffserv;   bit<16> totalLen;
    bit<16> id;         bit<16> fragOffset;
    bit<8>  ttl;        bit<8>  protocol;
    bit<16> checksum;
    bit<32> srcAddr;    bit<32> dstAddr;
}

struct headers  { ipv4_t ipv4; }
struct metadata { }

control Ingress(inout headers hdr, inout metadata meta, inout standard_metadata_t std) {
    action drop() { mark_to_drop(std); }

    action forward(bit<9> port) {
        std.egress_spec = port;
        hdr.ipv4.ttl = hdr.ipv4.ttl - 1;
    }

    table routes {
        key = { hdr.ipv4.dstAddr: lpm; }
        actions = { forward; drop; }
        size = 1024;
        default_action = drop();
    }

    apply {
        if (hdr.ipv4.isValid() && hdr.ipv4.ttl > 1) routes.apply();
        else drop();
    }
}
