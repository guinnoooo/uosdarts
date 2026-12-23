-- Alt Art cards are now numbered to 50, not 100. None had passed 15.
update card_catalogue set print_run = 50 where kind = 'alt-art' and print_run = 100;
