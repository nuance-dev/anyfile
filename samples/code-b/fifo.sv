// A queue between two parts of a chip, with its own checks
module fifo #(
    parameter type T = logic [31:0],
    parameter int DEPTH = 16
) (
    input  logic clk, rst_n,
    input  T     in_data,
    input  logic in_valid,
    output logic in_ready,
    output T     out_data,
    output logic out_valid,
    input  logic out_ready
);
    localparam int W = $clog2(DEPTH);

    T memory [DEPTH];
    logic [W:0] head, tail;

    assign in_ready  = !(head[W] != tail[W] && head[W-1:0] == tail[W-1:0]);
    assign out_valid = head != tail;
    assign out_data  = memory[tail[W-1:0]];

    always_ff @(posedge clk or negedge rst_n) begin
        if (!rst_n) begin
            head <= '0;
            tail <= '0;
        end else begin
            if (in_valid && in_ready) begin
                memory[head[W-1:0]] <= in_data;
                head <= head + 1'b1;
            end
            if (out_valid && out_ready) tail <= tail + 1'b1;
        end
    end

    // What waits must not change
    assert property (@(posedge clk) disable iff (!rst_n)
        out_valid && !out_ready |=> out_valid && $stable(out_data))
        else $error("the head of the queue moved");
endmodule : fifo
