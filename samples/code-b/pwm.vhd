library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;

-- Dims a lamp by switching it quickly
entity pwm is
    generic (
        WIDTH : positive := 8
    );
    port (
        clk   : in  std_logic;
        reset : in  std_logic;
        level : in  unsigned(WIDTH - 1 downto 0);
        lamp  : out std_logic
    );
end entity pwm;

architecture rtl of pwm is
    signal count : unsigned(WIDTH - 1 downto 0) := (others => '0');
begin

    counter : process (clk)
    begin
        if rising_edge(clk) then
            if reset = '1' then
                count <= (others => '0');
                lamp  <= '0';
            else
                count <= count + 1;
                if count < level then
                    lamp <= '1';
                else
                    lamp <= '0';
                end if;
            end if;
        end if;
    end process counter;

end architecture rtl;
