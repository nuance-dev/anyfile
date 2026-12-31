`timescale 1ns / 1ps

// Sends one byte at a time: a start bit, eight data bits, a stop bit
module uart_tx #(
    parameter CLOCK_HZ = 50_000_000,
    parameter BAUD     = 115_200
) (
    input  wire       clk,
    input  wire       rst_n,
    input  wire [7:0] data,
    input  wire       start,
    output reg        tx,
    output wire       busy
);
    localparam TICKS = CLOCK_HZ / BAUD;

    reg [$clog2(TICKS)-1:0] tick;
    reg [3:0] left;
    reg [9:0] frame;

    assign busy = (left != 0);

    always @(posedge clk or negedge rst_n) begin
        if (!rst_n) begin
            tx    <= 1'b1;
            left  <= 4'd0;
            tick  <= 0;
            frame <= 10'h3FF;
        end else if (!busy) begin
            if (start) begin
                frame <= {1'b1, data, 1'b0};
                left  <= 4'd10;
                tick  <= 0;
            end
        end else if (tick == TICKS - 1) begin
            tick  <= 0;
            tx    <= frame[0];
            frame <= {1'b1, frame[9:1]};
            left  <= left - 1'b1;
        end else begin
            tick <= tick + 1'b1;
        end
    end
endmodule
