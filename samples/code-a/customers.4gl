IMPORT util
DATABASE stores

TYPE t_customer RECORD LIKE customer.*

MAIN
    DEFINE customers DYNAMIC ARRAY OF t_customer
    DEFINE i INTEGER

    DECLARE c CURSOR FOR
        SELECT * FROM customer
            WHERE city = "Redwood City"
            ORDER BY lname

    LET i = 1
    FOREACH c INTO customers[i].*
        LET i = i + 1
    END FOREACH
    CALL customers.deleteElement(i)

    OPEN WINDOW w WITH FORM "customers"
    DISPLAY ARRAY customers TO s_list.*
        ON ACTION print
            CALL print_one(customers[arr_curr()].*)
    END DISPLAY
    CLOSE WINDOW w
END MAIN

FUNCTION print_one(c t_customer)
    DISPLAY c.fname CLIPPED, " ", c.lname CLIPPED
END FUNCTION
